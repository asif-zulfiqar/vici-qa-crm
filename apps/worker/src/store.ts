// The store: every database read and write of the sync jobs, in one place.
// Jobs only call these methods and never use Prisma directly. Tests give the jobs an in-memory
// fake with the same methods (test/fakes.ts), so no test needs a real database.
//
// Every write is idempotent: rows are upserted on their natural key, so running a job twice
// never duplicates rows. Bulk writes are ONE statement per 500 rows (store-sql.ts), each retried
// once on a deadlock or serialization error (write-retry.ts). The store never opens a
// transaction itself, so `npm run store:check` can run it inside one and roll everything back.
import type { Prisma } from "@vici/db";
import { vicidialDayRange } from "@vici/shared";
import { chunks } from "./bulk-sql";
import {
  callRowChanged,
  dayToDbDate,
  type AgentRow,
  type CallbackRow,
  type CampaignReading,
  type CampaignRow,
  type CallRow,
  type DailyStatRow,
  type DispoCountRow,
  type HourStatRow,
  type LeadCallRow,
  type LeadRow,
  type LeadStatusHitRow,
  type PendingCall,
  type SnapshotRow,
  type UnmatchedCall,
} from "./rows";
import {
  agentStatements,
  callbackStatements,
  callRecordingUpdateStatements,
  campaignStatements,
  dailyStatStatements,
  dispoCountStatements,
  dispoStaleDeleteStatement,
  hourStatStatements,
  leadCallStatements,
  leadStatements,
  leadStatusHitStatements,
  outcomeUpdateStatements,
  type OutcomeUpdate,
} from "./store-sql";
import { withWriteRetry } from "./write-retry";

export type RunResult = {
  status: "success" | "failed";
  rowsWritten: number;
  error: string | null;
  notes: string | null;
};

export interface SyncStore {
  /** Upserts agents. With `seenAt` (live floor) it also sets last_seen_at. Returns rows written. */
  upsertAgents(rows: AgentRow[], seenAt: Date | null): Promise<number>;
  /** Inserts snapshots; a row that already exists (same agent and time) is skipped. */
  insertSnapshots(rows: SnapshotRow[]): Promise<number>;
  upsertDailyStats(rows: DailyStatRow[]): Promise<number>;
  /** Agents in that day's agent_daily_stats plus agents seen on the live floor that day. */
  agentsActiveOn(day: string): Promise<string[]>;
  /** Inserts new calls and updates only calls whose recording data changed. Never touches status. */
  saveCalls(rows: CallRow[]): Promise<number>;
  /** The ids of these recordings that are not in calls yet (call it before saveCalls). */
  newRecordingIds(recordingIds: string[]): Promise<string[]>;
  /** Calls with no status, a phone, fewer than `maxAttempts` tries, started before `startedBefore`. */
  findCallsWithoutStatus(rules: {
    maxAttempts: number;
    startedBefore: Date;
  }): Promise<PendingCall[]>;
  /**
   * Read only, for `outcomes:check`: calls with no status started before `startedBefore`, with
   * ANY number of tries (also the ones the sync gave up on), newest first, at most `limit`.
   * `withoutPhone`: how many such calls have no phone (they can never be matched).
   */
  unmatchedCalls(args: { startedBefore: Date; limit: number }): Promise<{ calls: UnmatchedCall[]; withoutPhone: number }>;
  /**
   * Fills the outcome of calls that still have no status (others are left alone). A null
   * listId keeps the list id the call has (it may come from its lead). Returns the recording
   * ids that got their outcome.
   */
  saveCallOutcomes(updates: OutcomeUpdate[]): Promise<string[]>;
  /** Adds 1 to outcome_attempts of these calls (only while they have no status). Returns calls changed. */
  markOutcomesMissing(recordingIds: string[], checkedAt: Date): Promise<number>;
  /** Inserts status codes we have not seen yet; never changes an existing one (or its name). */
  addStatusCodes(codes: string[]): Promise<number>;
  upsertLeadStatusHits(rows: LeadStatusHitRow[]): Promise<number>;
  upsertCallbacks(rows: CallbackRow[]): Promise<number>;
  upsertCampaigns(rows: CampaignRow[]): Promise<number>;

  /** lead_calls: every phone_number_log row read (upsert on phone, call date, user). */
  upsertLeadCalls(rows: LeadCallRow[]): Promise<number>;
  /** The lead ids of the list that are not in leads yet. */
  missingLeadIds(leadIds: string[]): Promise<string[]>;
  upsertLeads(rows: LeadRow[]): Promise<number>;
  /** agent_hour_stats (upsert on agent, day, hour: a later run in the same hour wins). */
  upsertHourStats(rows: HourStatRow[]): Promise<number>;
  /** Calls of the Eastern day that have no campaign yet. */
  callsWithoutCampaign(day: string): Promise<{ recordingId: string; vicidialUser: string; startedAt: Date }[]>;
  /** Live-floor readings with a campaign of these agents, from <= takenAt <= to. */
  campaignReadings(users: string[], from: Date, to: Date): Promise<CampaignReading[]>;
  /** Sets the campaign of calls that still have none. Returns calls changed. */
  setCallCampaigns(updates: { recordingId: string; campaignId: string }[]): Promise<number>;
  /** Calls of the day without a list id get their lead's list id. Returns calls changed. */
  fillListIdsFromLeads(day: string): Promise<number>;
  /** Every campaign id we know (from campaigns_list). */
  campaignIds(): Promise<string[]>;
  /**
   * Makes the day's dispo_report_counts equal to `rows`: upserts them, then deletes the day's
   * other rows (a status that dropped out of the report). Returns rows written.
   */
  replaceDispoCounts(day: string, rows: DispoCountRow[]): Promise<number>;
  deleteSnapshotsBefore(before: Date): Promise<number>;
  deleteSyncRunsBefore(before: Date): Promise<number>;

  /** sync_runs: writes a "running" row and returns its id. */
  startRun(job: string): Promise<number>;
  finishRun(id: number, result: RunResult): Promise<void>;
  /** Marks runs left "running" by a worker that stopped (crash, kill) as failed. */
  failStaleRuns(startedBefore: Date): Promise<number>;
  /** True if a run whose job name starts with `jobPrefix` started at or after `since`. */
  hasRunSince(jobPrefix: string, since: Date): Promise<boolean>;

  close(): Promise<void>;
}

export type { OutcomeUpdate };

const CALL_FIELDS = {
  recordingId: true,
  vicidialUser: true,
  leadId: true,
  phone: true,
  startedAt: true,
  durationSec: true,
  recordingUrl: true,
} as const;

/** Ids per `IN (...)` list. */
const ID_CHUNK = 1000;

/**
 * `db` is the Prisma client, or a transaction client (store:check runs the store inside one
 * transaction and rolls it back). `close` disconnects the real client.
 */
export function createPrismaStore(db: Prisma.TransactionClient, options: { close?: () => Promise<void> } = {}): SyncStore {
  /** Runs the statements one after another, each retried once; returns the rows they touched. */
  const execute = async (statements: Prisma.Sql[]): Promise<number> => {
    let touched = 0;
    for (const statement of statements) touched += await withWriteRetry(() => db.$executeRaw(statement));
    return touched;
  };

  return {
    upsertAgents(rows, seenAt) {
      return execute(agentStatements(rows, seenAt));
    },

    async insertSnapshots(rows) {
      if (rows.length === 0) return 0;
      // One INSERT ... ON CONFLICT DO NOTHING; a live-floor run has one row per agent.
      return (await withWriteRetry(() => db.agentStatusSnapshot.createMany({ data: rows, skipDuplicates: true }))).count;
    },

    upsertDailyStats(rows) {
      return execute(dailyStatStatements(rows));
    },

    async agentsActiveOn(day) {
      const { start, end } = vicidialDayRange(day);
      const [stats, snapshots] = await Promise.all([
        db.agentDailyStat.findMany({
          where: { statDate: dayToDbDate(day) },
          select: { vicidialUser: true },
        }),
        db.agentStatusSnapshot.findMany({
          where: { takenAt: { gte: start, lt: end } },
          select: { vicidialUser: true },
          distinct: ["vicidialUser"],
        }),
      ]);
      return [...new Set([...stats, ...snapshots].map((r) => r.vicidialUser))].sort();
    },

    async saveCalls(rows) {
      if (rows.length === 0) return 0;
      const stored = await db.call.findMany({
        where: { recordingId: { in: rows.map((r) => r.recordingId) } },
        select: CALL_FIELDS,
      });
      const byId = new Map(stored.map((s) => [s.recordingId, s]));
      const fresh = rows.filter((r) => !byId.has(r.recordingId));
      const changed = rows.filter((r) => {
        const old = byId.get(r.recordingId);
        return old !== undefined && callRowChanged(old, r);
      });
      let written = 0;
      if (fresh.length > 0)
        written += (await withWriteRetry(() => db.call.createMany({ data: fresh, skipDuplicates: true }))).count;
      written += await execute(callRecordingUpdateStatements(changed));
      return written;
    },

    findCallsWithoutStatus({ maxAttempts, startedBefore }) {
      return db.call.findMany({
        where: {
          status: null,
          phone: { not: null },
          outcomeAttempts: { lt: maxAttempts },
          startedAt: { lte: startedBefore },
        },
        select: {
          recordingId: true,
          vicidialUser: true,
          phone: true,
          startedAt: true,
          outcomeAttempts: true,
        },
        orderBy: { startedAt: "asc" },
        take: 2000,
      });
    },

    async unmatchedCalls({ startedBefore, limit }) {
      const [rows, withoutPhone] = await Promise.all([
        db.call.findMany({
          where: { status: null, phone: { not: null }, startedAt: { lte: startedBefore } },
          select: {
            recordingId: true,
            vicidialUser: true,
            phone: true,
            startedAt: true,
            durationSec: true,
            outcomeAttempts: true,
          },
          orderBy: [{ startedAt: "desc" }, { recordingId: "desc" }],
          take: limit,
        }),
        db.call.count({ where: { status: null, phone: null, startedAt: { lte: startedBefore } } }),
      ]);
      // `phone: { not: null }` above: every row has a phone.
      const calls = rows.flatMap((row) => (row.phone === null ? [] : [{ ...row, phone: row.phone }]));
      return { calls, withoutPhone };
    },

    async newRecordingIds(recordingIds) {
      if (recordingIds.length === 0) return [];
      const known = await db.call.findMany({
        where: { recordingId: { in: recordingIds } },
        select: { recordingId: true },
      });
      const knownIds = new Set(known.map((c) => c.recordingId));
      return [...new Set(recordingIds)].filter((id) => !knownIds.has(id));
    },

    async saveCallOutcomes(updates) {
      const saved: string[] = [];
      for (const statement of outcomeUpdateStatements(updates)) {
        const rows = await withWriteRetry(() => db.$queryRaw<{ recording_id: string }[]>(statement));
        saved.push(...rows.map((r) => r.recording_id));
      }
      return saved;
    },

    async markOutcomesMissing(recordingIds, checkedAt) {
      let changed = 0;
      for (const ids of chunks([...new Set(recordingIds)].sort(), ID_CHUNK)) {
        changed += (
          await withWriteRetry(() =>
            db.call.updateMany({
              where: { recordingId: { in: ids }, status: null },
              data: { outcomeAttempts: { increment: 1 }, outcomeCheckedAt: checkedAt },
            }),
          )
        ).count;
      }
      return changed;
    },

    async addStatusCodes(codes) {
      if (codes.length === 0) return 0;
      const data = [...new Set(codes)].sort().map((status) => ({ status }));
      return (await withWriteRetry(() => db.vicidialStatus.createMany({ data, skipDuplicates: true }))).count;
    },

    upsertLeadStatusHits(rows) {
      return execute(leadStatusHitStatements(rows));
    },

    upsertCallbacks(rows) {
      return execute(callbackStatements(rows));
    },

    upsertCampaigns(rows) {
      return execute(campaignStatements(rows));
    },

    upsertLeadCalls(rows) {
      return execute(leadCallStatements(rows));
    },

    async missingLeadIds(leadIds) {
      const unique = [...new Set(leadIds)];
      if (unique.length === 0) return [];
      const known = await db.lead.findMany({ where: { leadId: { in: unique } }, select: { leadId: true } });
      const knownIds = new Set(known.map((l) => l.leadId));
      return unique.filter((id) => !knownIds.has(id));
    },

    upsertLeads(rows) {
      return execute(leadStatements(rows));
    },

    upsertHourStats(rows) {
      return execute(hourStatStatements(rows));
    },

    callsWithoutCampaign(day) {
      const { start, end } = vicidialDayRange(day);
      return db.call.findMany({
        where: { campaignId: null, startedAt: { gte: start, lt: end } },
        select: { recordingId: true, vicidialUser: true, startedAt: true },
      });
    },

    async campaignReadings(users, from, to) {
      if (users.length === 0) return [];
      const rows = await db.agentStatusSnapshot.findMany({
        where: { vicidialUser: { in: users }, takenAt: { gte: from, lte: to }, campaignId: { not: null } },
        select: { vicidialUser: true, takenAt: true, campaignId: true },
      });
      return rows.flatMap((r) => (r.campaignId === null ? [] : [{ ...r, campaignId: r.campaignId }]));
    },

    async setCallCampaigns(updates) {
      if (updates.length === 0) return 0;
      // One update per campaign (a handful), each only for calls that still have none.
      const byCampaign = new Map<string, string[]>();
      for (const { recordingId, campaignId } of updates)
        byCampaign.set(campaignId, [...(byCampaign.get(campaignId) ?? []), recordingId]);
      let changed = 0;
      for (const [campaignId, recordingIds] of [...byCampaign].sort(([a], [b]) => a.localeCompare(b))) {
        for (const ids of chunks(recordingIds.sort(), ID_CHUNK)) {
          changed += (
            await withWriteRetry(() =>
              db.call.updateMany({ where: { recordingId: { in: ids }, campaignId: null }, data: { campaignId } }),
            )
          ).count;
        }
      }
      return changed;
    },

    async fillListIdsFromLeads(day) {
      const { start, end } = vicidialDayRange(day);
      const calls = await db.call.findMany({
        where: { listId: null, leadId: { not: null }, startedAt: { gte: start, lt: end } },
        select: { recordingId: true, leadId: true },
      });
      const leadIds = [...new Set(calls.flatMap((c) => (c.leadId === null ? [] : [c.leadId])))];
      if (leadIds.length === 0) return 0;
      const leads = await db.lead.findMany({
        where: { leadId: { in: leadIds }, listId: { not: null } },
        select: { leadId: true, listId: true },
      });
      const listOf = new Map(leads.map((l) => [l.leadId, l.listId]));
      const byList = new Map<string, string[]>();
      for (const call of calls) {
        const listId = call.leadId === null ? undefined : listOf.get(call.leadId);
        if (listId) byList.set(listId, [...(byList.get(listId) ?? []), call.recordingId]);
      }
      let changed = 0;
      for (const [listId, recordingIds] of [...byList].sort(([a], [b]) => a.localeCompare(b))) {
        for (const ids of chunks(recordingIds.sort(), ID_CHUNK)) {
          changed += (
            await withWriteRetry(() =>
              db.call.updateMany({ where: { recordingId: { in: ids }, listId: null }, data: { listId } }),
            )
          ).count;
        }
      }
      return changed;
    },

    async campaignIds() {
      const rows = await db.campaign.findMany({ select: { campaignId: true }, orderBy: { campaignId: "asc" } });
      return rows.map((r) => r.campaignId);
    },

    async replaceDispoCounts(day, rows) {
      // Upsert first, then remove the rest: if the second step fails, the counts are still
      // right for every status in the report, and the next run removes the leftovers.
      await execute(dispoCountStatements(rows));
      await execute([dispoStaleDeleteStatement(dayToDbDate(day), rows)]);
      return rows.length;
    },

    async deleteSnapshotsBefore(before) {
      return (await db.agentStatusSnapshot.deleteMany({ where: { takenAt: { lt: before } } })).count;
    },

    async deleteSyncRunsBefore(before) {
      return (await db.syncRun.deleteMany({ where: { startedAt: { lt: before } } })).count;
    },

    async startRun(job) {
      return (await db.syncRun.create({ data: { job }, select: { id: true } })).id;
    },

    async finishRun(id, result) {
      await db.syncRun.update({
        where: { id },
        data: { ...result, finishedAt: new Date() },
      });
    },

    async failStaleRuns(startedBefore) {
      const { count } = await db.syncRun.updateMany({
        where: { status: "running", startedAt: { lt: startedBefore } },
        data: {
          status: "failed",
          finishedAt: new Date(),
          error: "worker stopped before the run finished",
        },
      });
      return count;
    },

    async hasRunSince(jobPrefix, since) {
      const count = await db.syncRun.count({
        where: { job: { startsWith: jobPrefix }, startedAt: { gte: since } },
      });
      return count > 0;
    },

    async close() {
      await options.close?.();
    },
  };
}
