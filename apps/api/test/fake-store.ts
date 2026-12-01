// An in-memory ReadStore for api tests: the same methods as the Prisma store, over plain arrays.
// All data is masked test data (phones 555-01xx, ids like 1001).
import type { OutcomeCategoryOption } from "@vici/shared";
import type { OutcomeCondition, OutcomeMapping } from "../src/lib/resolve-outcome";
import type {
  AgentRecord,
  CallbackRecord,
  CallFilter,
  CallRecord,
  DailyStatRecord,
  DispoCountRecord,
  HourStatRecord,
  LeadCallRecord,
  LeadRecord,
  LeadState,
  ReadStore,
  SnapshotRecord,
  SyncRunRecord,
} from "../src/services/read-store";

export type FakeData = {
  agents: AgentRecord[];
  snapshots: SnapshotRecord[];
  dailyStats: DailyStatRecord[];
  calls: CallRecord[];
  mappings: OutcomeMapping[];
  /** Outcome categories with their sort order (the fake sorts like the real query). */
  categories: (OutcomeCategoryOption & { sortOrder: number })[];
  statusNames: Map<string, string | null>;
  syncRuns: SyncRunRecord[];
  hourStats: HourStatRecord[];
  leads: LeadRecord[];
  leadCalls: LeadCallRecord[];
  callbacks: CallbackRecord[];
  /** Current lead status and phone, as leadStates() answers it. */
  leadStates: Map<string, LeadState>;
  settings: Map<string, unknown>;
  dispoCounts: DispoCountRecord[];
};

export const emptyData = (): FakeData => ({
  agents: [],
  snapshots: [],
  dailyStats: [],
  calls: [],
  mappings: [],
  categories: [],
  statusNames: new Map(),
  syncRuns: [],
  hourStats: [],
  leads: [],
  leadCalls: [],
  callbacks: [],
  leadStates: new Map(),
  settings: new Map(),
  dispoCounts: [],
});

const inUsers = (users: string[] | null, user: string) => users === null || users.includes(user);
const newestFirst = <T extends { startedAt: Date }>(a: T, b: T) => b.startedAt.getTime() - a.startedAt.getTime();

function matchesOutcome(call: CallRecord, conditions: OutcomeCondition[]): boolean {
  return conditions.some((c) => {
    if (call.status !== c.status) return false;
    if ("campaignIn" in c) return call.campaignId !== null && c.campaignIn.includes(call.campaignId);
    return call.campaignId === null || !c.campaignNotIn.includes(call.campaignId);
  });
}

function matchesCall(call: CallRecord, f: CallFilter): boolean {
  return (
    call.startedAt >= f.start &&
    call.startedAt < f.end &&
    inUsers(f.users, call.vicidialUser) &&
    (f.status === undefined || call.status === f.status) &&
    (f.campaign === undefined || call.campaignId === f.campaign) &&
    (f.minLengthSec === undefined || (call.durationSec ?? -1) >= f.minLengthSec) &&
    (f.hasStatus === undefined || (call.status !== null) === f.hasStatus) &&
    (f.outcome === undefined || matchesOutcome(call, f.outcome))
  );
}

export function createFakeStore(data: FakeData = emptyData()): ReadStore {
  const runsOf = (job: string) => data.syncRuns.filter((run) => run.job === job).sort(newestFirst);
  return {
    async teamMembers(team) {
      return data.agents.filter((a) => a.userGroup === team).map((a) => a.vicidialUser);
    },
    async agents(users) {
      return data.agents
        .filter((a) => inUsers(users, a.vicidialUser))
        .sort((a, b) => a.vicidialUser.localeCompare(b.vicidialUser));
    },
    async latestSnapshotAt() {
      const times = data.snapshots.map((s) => s.takenAt.getTime());
      return times.length ? new Date(Math.max(...times)) : null;
    },
    async snapshots(users, since, until) {
      return data.snapshots.filter((s) => inUsers(users, s.vicidialUser) && s.takenAt >= since && s.takenAt <= until);
    },
    async dailyStats(fromDay, toDay, users) {
      return data.dailyStats
        .filter((d) => d.statDate >= fromDay && d.statDate <= toDay && inUsers(users, d.vicidialUser))
        .sort((a, b) => a.statDate.localeCompare(b.statDate) || a.vicidialUser.localeCompare(b.vicidialUser));
    },
    async calls(filter, { skip, take }) {
      const all = data.calls.filter((c) => matchesCall(c, filter)).sort(newestFirst);
      return { items: all.slice(skip, skip + take), total: all.length };
    },
    async call(recordingId) {
      return data.calls.find((c) => c.recordingId === recordingId) ?? null;
    },
    async callsToPhone(phone, users, exceptRecordingId, take) {
      return data.calls
        .filter((c) => c.phone === phone && c.recordingId !== exceptRecordingId && inUsers(users, c.vicidialUser))
        .sort(newestFirst)
        .slice(0, take);
    },
    async statusMappings() {
      return data.mappings;
    },
    async outcomeCategories() {
      return [...data.categories]
        .sort((a, b) => a.sortOrder - b.sortOrder || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .map(({ sortOrder: _sortOrder, ...category }) => category);
    },
    async statusNames() {
      return data.statusNames;
    },
    async lastRun(job) {
      return runsOf(job)[0] ?? null;
    },
    async latestRuns(jobs, status) {
      const out = new Map<string, SyncRunRecord>();
      for (const job of jobs) {
        const run = runsOf(job).find((r) => status === undefined || r.status === status);
        if (run) out.set(job, run);
      }
      return out;
    },
    async lastSuccess(job) {
      return runsOf(job).find((run) => run.status === "success") ?? null;
    },
    async hourStats(fromDay, toDay, users) {
      return data.hourStats.filter((h) => h.statDate >= fromDay && h.statDate <= toDay && inUsers(users, h.vicidialUser));
    },
    async allCalls(filter, limit) {
      return data.calls
        .filter((c) => matchesCall(c, filter))
        .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
        .slice(0, limit);
    },
    async *readings(users, since, until) {
      const rows = data.snapshots
        .filter((s) => inUsers(users, s.vicidialUser) && s.takenAt >= since && s.takenAt < until)
        .map(({ vicidialUser, takenAt, status, pauseCode, campaignId }) => ({ vicidialUser, takenAt, status, pauseCode, campaignId }))
        .sort((a, b) => a.vicidialUser.localeCompare(b.vicidialUser) || a.takenAt.getTime() - b.takenAt.getTime());
      // Small batches, so tests cover readings that span two batches.
      for (let i = 0; i < rows.length; i += 3) yield rows.slice(i, i + 3);
    },
    async lead(leadId) {
      return data.leads.find((l) => l.leadId === leadId) ?? null;
    },
    async leadCalls(phones) {
      return data.leadCalls
        .filter((c) => phones.includes(c.phone))
        .sort((a, b) => b.callDate.getTime() - a.callDate.getTime() || a.vicidialUser.localeCompare(b.vicidialUser));
    },
    async callsOfLead(leadId) {
      return data.calls.filter((c) => c.leadId === leadId).sort(newestFirst);
    },
    async callbacksOfLead(leadId) {
      return data.callbacks.filter((c) => c.leadId === leadId).sort((a, b) => b.callbackAt.getTime() - a.callbackAt.getTime());
    },
    async callbacksSince(since) {
      return data.callbacks.filter((c) => c.callbackAt >= since).sort((a, b) => a.callbackAt.getTime() - b.callbackAt.getTime());
    },
    async leadStates(leadIds) {
      return new Map([...data.leadStates].filter(([id]) => leadIds.includes(id)));
    },
    async settingValues(keys) {
      return new Map([...data.settings].filter(([key]) => keys.includes(key)));
    },
    async dispoCounts(fromDay, toDay) {
      return data.dispoCounts.filter((d) => d.statDate >= fromDay && d.statDate <= toDay);
    },
    async callStatusCounts(start, end) {
      const counts = new Map<string, number>();
      for (const c of data.calls)
        if (c.status !== null && c.startedAt >= start && c.startedAt < end) counts.set(c.status, (counts.get(c.status) ?? 0) + 1);
      return counts;
    },
    async runStarts(job, status, since) {
      return data.syncRuns
        .filter((r) => r.job === job && r.status === status && r.startedAt >= since)
        .map((r) => r.startedAt)
        .sort((a, b) => a.getTime() - b.getTime());
    },
    async syncRuns({ job, status }, { skip, take }) {
      const all = data.syncRuns
        .filter((run) => (job === undefined || run.job === job) && (status === undefined || run.status === status))
        .sort(newestFirst);
      return { items: all.slice(skip, skip + take), total: all.length };
    },
  };
}

/** A call with masked defaults. */
export function makeCall(overrides: Partial<CallRecord> & { recordingId: string }): CallRecord {
  return {
    vicidialUser: "1004",
    leadId: "70001",
    phone: "5550100001",
    startedAt: new Date("2026-11-25T15:00:00Z"),
    durationSec: 90,
    campaignId: "MAIN",
    listId: "1001",
    status: "NI",
    callLengthSec: 88,
    hangupReason: "AGENT",
    ...overrides,
  };
}
