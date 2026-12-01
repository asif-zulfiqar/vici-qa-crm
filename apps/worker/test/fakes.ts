// Fakes for tests: an in-memory store and a VICIdial client that answers from fixtures.
// The fake store keeps rows in Maps keyed by the same natural keys as the real tables, so
// "running a job twice must not duplicate rows" can be tested without a database.
import {
  parseAgentStatsExport,
  parseCallDispoReport,
  parseCampaignsList,
  parseLeadAllInfo,
  parseLeadStatusSearch,
  parseLoggedInAgents,
  parsePhoneNumberLog,
  parseRecordingLookup,
  vicidialDayRange,
} from "@vici/shared";
import type { JobContext, WorkerVici } from "../src/jobs/context";
import { silentLogger } from "../src/log";
import {
  callRowChanged,
  dayToDbDate,
  type AgentRow,
  type CallbackRow,
  type CallOutcome,
  type DispoCountRow,
  type HourStatRow,
  type LeadCallRow,
  type LeadRow,
  type CallRow,
  type CampaignRow,
  type DailyStatRow,
  type LeadStatusHitRow,
  type SnapshotRow,
} from "../src/rows";
import type { RunResult, SyncStore } from "../src/store";
import { fixture } from "./helpers";

export type StoredCall = CallRow & {
  campaignId: string | null;
  status: string | null;
  listId: string | null;
  callLengthSec: number | null;
  hangupReason: string | null;
  outcomeAttempts: number;
  outcomeCheckedAt: Date | null;
};

export type StoredRun = {
  id: number;
  job: string;
  startedAt: Date;
  status: string;
  rowsWritten: number;
  error: string | null;
  notes: string | null;
};

export function createFakeStore(now: () => Date = () => new Date()) {
  const tables = {
    agents: new Map<string, AgentRow & { lastSeenAt: Date | null }>(),
    snapshots: new Map<string, SnapshotRow>(),
    dailyStats: new Map<string, DailyStatRow>(),
    calls: new Map<string, StoredCall>(),
    statuses: new Set<string>(),
    hits: new Map<string, LeadStatusHitRow>(),
    callbacks: new Map<string, CallbackRow>(),
    campaigns: new Map<string, CampaignRow>(),
    runs: [] as StoredRun[],
    /** key "phone callDateISO user" */
    leadCalls: new Map<string, LeadCallRow>(),
    leads: new Map<string, LeadRow>(),
    /** key "user YYYY-MM-DD hour" */
    hourStats: new Map<string, HourStatRow>(),
    dispoCounts: [] as DispoCountRow[],
  };

  const store: SyncStore = {
    async upsertAgents(rows, seenAt) {
      for (const row of rows) {
        const old = tables.agents.get(row.vicidialUser);
        tables.agents.set(row.vicidialUser, {
          ...row,
          lastSeenAt: seenAt ?? old?.lastSeenAt ?? null,
        });
      }
      return rows.length;
    },
    async insertSnapshots(rows) {
      let count = 0;
      for (const row of rows) {
        const key = `${row.vicidialUser}|${row.takenAt.toISOString()}`;
        if (!tables.snapshots.has(key)) {
          tables.snapshots.set(key, row);
          count++;
        }
      }
      return count;
    },
    async upsertDailyStats(rows) {
      for (const row of rows)
        tables.dailyStats.set(
          `${row.vicidialUser}|${row.statDate.toISOString()}`,
          row,
        );
      return rows.length;
    },
    async agentsActiveOn(day) {
      const { start, end } = vicidialDayRange(day);
      const users = new Set<string>();
      for (const s of tables.dailyStats.values())
        if (s.statDate.getTime() === dayToDbDate(day).getTime())
          users.add(s.vicidialUser);
      for (const s of tables.snapshots.values())
        if (s.takenAt >= start && s.takenAt < end) users.add(s.vicidialUser);
      return [...users].sort();
    },
    async saveCalls(rows) {
      let written = 0;
      for (const row of rows) {
        const old = tables.calls.get(row.recordingId);
        if (!old) {
          tables.calls.set(row.recordingId, {
            ...row,
            campaignId: null,
            status: null,
            listId: null,
            callLengthSec: null,
            hangupReason: null,
            outcomeAttempts: 0,
            outcomeCheckedAt: null,
          });
          written++;
        } else if (callRowChanged(old, row)) {
          tables.calls.set(row.recordingId, { ...old, ...row });
          written++;
        }
      }
      return written;
    },
    async findCallsWithoutStatus({ maxAttempts, startedBefore }) {
      return [...tables.calls.values()]
        .filter(
          (c) =>
            c.status === null &&
            c.phone !== null &&
            c.outcomeAttempts < maxAttempts &&
            c.startedAt <= startedBefore,
        )
        .map((c) => ({
          recordingId: c.recordingId,
          vicidialUser: c.vicidialUser,
          phone: c.phone,
          startedAt: c.startedAt,
          outcomeAttempts: c.outcomeAttempts,
        }));
    },
    async unmatchedCalls({ startedBefore, limit }) {
      const open = [...tables.calls.values()].filter((c) => c.status === null && c.startedAt <= startedBefore);
      const calls = open
        .flatMap((c) =>
          c.phone === null
            ? []
            : [
                {
                  recordingId: c.recordingId,
                  vicidialUser: c.vicidialUser,
                  phone: c.phone,
                  startedAt: c.startedAt,
                  durationSec: c.durationSec,
                  outcomeAttempts: c.outcomeAttempts,
                },
              ],
        )
        .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime() || b.recordingId.localeCompare(a.recordingId))
        .slice(0, limit);
      return { calls, withoutPhone: open.filter((c) => c.phone === null).length };
    },
    async saveCallOutcomes(updates) {
      const saved: string[] = [];
      for (const { recordingId, outcome, checkedAt } of updates) {
        const call = tables.calls.get(recordingId);
        if (!call || call.status !== null) continue;
        const { listId, ...rest }: CallOutcome = outcome;
        tables.calls.set(recordingId, {
          ...call,
          ...rest,
          // Like the real store: a null listId keeps the one the call has.
          listId: listId ?? call.listId,
          outcomeCheckedAt: checkedAt,
        });
        saved.push(recordingId);
      }
      return saved;
    },
    async newRecordingIds(recordingIds) {
      return [...new Set(recordingIds)].filter((id) => !tables.calls.has(id));
    },
    async upsertLeadCalls(rows) {
      for (const row of rows)
        tables.leadCalls.set(`${row.phone} ${row.callDate.toISOString()} ${row.vicidialUser}`, row);
      return rows.length;
    },
    async missingLeadIds(leadIds) {
      return [...new Set(leadIds)].filter((id) => !tables.leads.has(id));
    },
    async upsertLeads(rows) {
      for (const row of rows) tables.leads.set(row.leadId, row);
      return rows.length;
    },
    async upsertHourStats(rows) {
      for (const row of rows)
        tables.hourStats.set(`${row.vicidialUser} ${row.statDate.toISOString().slice(0, 10)} ${row.hour}`, row);
      return rows.length;
    },
    async callsWithoutCampaign(day) {
      const { start, end } = vicidialDayRange(day);
      return [...tables.calls.values()]
        .filter((c) => c.campaignId === null && c.startedAt >= start && c.startedAt < end)
        .map((c) => ({ recordingId: c.recordingId, vicidialUser: c.vicidialUser, startedAt: c.startedAt }));
    },
    async campaignReadings(users, from, to) {
      return [...tables.snapshots.values()].flatMap((s) =>
        users.includes(s.vicidialUser) && s.takenAt >= from && s.takenAt <= to && s.campaignId !== null
          ? [{ vicidialUser: s.vicidialUser, takenAt: s.takenAt, campaignId: s.campaignId }]
          : [],
      );
    },
    async setCallCampaigns(updates) {
      let changed = 0;
      for (const { recordingId, campaignId } of updates) {
        const call = tables.calls.get(recordingId);
        if (call && call.campaignId === null) {
          tables.calls.set(recordingId, { ...call, campaignId });
          changed++;
        }
      }
      return changed;
    },
    async campaignIds() {
      return [...tables.campaigns.keys()].sort();
    },
    async replaceDispoCounts(day, rows) {
      const statDate = dayToDbDate(day).getTime();
      tables.dispoCounts = [...tables.dispoCounts.filter((r) => r.statDate.getTime() !== statDate), ...rows];
      return rows.length;
    },
    async fillListIdsFromLeads(day) {
      const { start, end } = vicidialDayRange(day);
      let changed = 0;
      for (const call of tables.calls.values()) {
        if (call.listId !== null || call.leadId === null || call.startedAt < start || call.startedAt >= end) continue;
        const listId = tables.leads.get(call.leadId)?.listId ?? null;
        if (listId !== null) {
          tables.calls.set(call.recordingId, { ...call, listId });
          changed++;
        }
      }
      return changed;
    },
    async markOutcomesMissing(recordingIds, checkedAt) {
      let changed = 0;
      for (const recordingId of new Set(recordingIds)) {
        const call = tables.calls.get(recordingId);
        if (call && call.status === null) {
          tables.calls.set(recordingId, { ...call, outcomeAttempts: call.outcomeAttempts + 1, outcomeCheckedAt: checkedAt });
          changed++;
        }
      }
      return changed;
    },
    async addStatusCodes(codes) {
      let count = 0;
      for (const code of codes) {
        if (!tables.statuses.has(code)) {
          tables.statuses.add(code);
          count++;
        }
      }
      return count;
    },
    async upsertLeadStatusHits(rows) {
      for (const row of rows)
        tables.hits.set(
          `${row.status}|${row.callDate.toISOString()}|${row.leadId}`,
          row,
        );
      return rows.length;
    },
    async upsertCallbacks(rows) {
      for (const row of rows)
        tables.callbacks.set(
          `${row.leadId}|${row.callbackAt.toISOString()}`,
          row,
        );
      return rows.length;
    },
    async upsertCampaigns(rows) {
      for (const row of rows) tables.campaigns.set(row.campaignId, row);
      return rows.length;
    },
    async deleteSnapshotsBefore(before) {
      let count = 0;
      for (const [key, row] of tables.snapshots) {
        if (row.takenAt < before) {
          tables.snapshots.delete(key);
          count++;
        }
      }
      return count;
    },
    async deleteSyncRunsBefore(before) {
      const keep = tables.runs.filter((r) => r.startedAt >= before);
      const count = tables.runs.length - keep.length;
      tables.runs = keep;
      return count;
    },
    async startRun(job) {
      const id = tables.runs.length + 1;
      tables.runs.push({
        id,
        job,
        startedAt: now(),
        status: "running",
        rowsWritten: 0,
        error: null,
        notes: null,
      });
      return id;
    },
    async finishRun(id, result: RunResult) {
      const run = tables.runs.find((r) => r.id === id);
      if (run) Object.assign(run, result);
    },
    async failStaleRuns(startedBefore) {
      let count = 0;
      for (const run of tables.runs) {
        if (run.status === "running" && run.startedAt < startedBefore) {
          Object.assign(run, {
            status: "failed",
            error: "worker stopped before the run finished",
          });
          count++;
        }
      }
      return count;
    },
    async hasRunSince(jobPrefix, since) {
      return tables.runs.some(
        (r) => r.job.startsWith(jobPrefix) && r.startedAt >= since,
      );
    },
    async close() {},
  };

  return { store, tables };
}

/** A VICIdial client that answers from the fixtures. Override any method in a test. */
export function createFakeVici(overrides: Partial<WorkerVici> = {}) {
  const calls: string[] = [];
  const vici: WorkerVici = {
    async loggedInAgents() {
      calls.push("logged_in_agents");
      return parseLoggedInAgents(fixture("logged_in_agents.json"));
    },
    async agentStatsExport() {
      calls.push("agent_stats_export");
      return parseAgentStatsExport(fixture("agent_stats_export.json"));
    },
    async recordingLookup(user) {
      calls.push(`recording_lookup ${user}`);
      return user === "1004"
        ? parseRecordingLookup(fixture("recording_lookup.json"))
        : [];
    },
    async phoneNumberLog() {
      calls.push("phone_number_log");
      return parsePhoneNumberLog(fixture("phone_number_log.json"));
    },
    async leadAllInfo(leadId) {
      calls.push(`lead_all_info ${leadId}`);
      // The fixture lead (masked), answered for any lead id. Tests override this for "not found".
      return parseLeadAllInfo(fixture("lead_all_info.json")).map((lead) => ({ ...lead, leadId }));
    },
    async leadStatusSearch(status) {
      calls.push(`lead_status_search ${status}`);
      return status === "CALLBK"
        ? parseLeadStatusSearch(fixture("lead_status_search.txt"))
        : [];
    },
    async leadCallbackInfo() {
      calls.push("lead_callback_info");
      return [];
    },
    async callDispoReport(dateFrom, dateTo, campaignIds) {
      calls.push(`call_dispo_report ${dateFrom} ${dateTo} ${campaignIds.join("-")}`);
      return parseCallDispoReport(fixture("call_dispo_report.txt"));
    },
    async campaignsList() {
      calls.push("campaigns_list");
      return parseCampaignsList(fixture("campaigns_list.json"));
    },
    ...overrides,
  };
  return { vici, calls };
}

export function fakeContext(
  options: { now?: Date; vici?: Partial<WorkerVici> } = {},
) {
  const now = () => options.now ?? new Date();
  const { store, tables } = createFakeStore(now);
  const { vici, calls } = createFakeVici(options.vici);
  const ctx: JobContext = { vici, store, log: silentLogger, now };
  return { ctx, tables, calls };
}
