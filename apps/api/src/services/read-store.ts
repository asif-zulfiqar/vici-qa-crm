// Every database read of the data routes, in one place (like the worker's store).
// Routes only call these methods. Tests use an in-memory fake with the same methods
// (test/fake-store.ts), so no test needs a real database.
//
// `users: string[] | null` limits a query to those VICIdial users; null = no limit. The caller
// works it out from the user's scope and filters (services/scope.ts).
import { Prisma, type PrismaClient } from "@vici/db";
import type { OutcomeCategoryOption, SyncRunStatus } from "@vici/shared";
import type { OutcomeCondition, OutcomeMapping } from "../lib/resolve-outcome";

export type AgentRecord = {
  vicidialUser: string;
  fullName: string | null;
  userGroup: string | null;
  active: boolean;
  lastSeenAt: Date;
};

export type SnapshotRecord = {
  vicidialUser: string;
  takenAt: Date;
  campaignId: string | null;
  status: string;
  pauseCode: string | null;
  callsToday: number | null;
};

export type DailyStatRecord = {
  vicidialUser: string;
  /** Eastern day "YYYY-MM-DD". */
  statDate: string;
  calls: number;
  loggedInSec: number;
  talkSec: number;
  pauseSec: number;
  waitSec: number;
  dispoSec: number;
  deadSec: number;
};

/** A call as the API reads it. Never the recording URL: that stays on the server. */
export type CallRecord = {
  recordingId: string;
  vicidialUser: string;
  leadId: string | null;
  phone: string | null;
  startedAt: Date;
  durationSec: number | null;
  campaignId: string | null;
  listId: string | null;
  status: string | null;
  callLengthSec: number | null;
  hangupReason: string | null;
};

export type CallFilter = {
  start: Date;
  end: Date;
  users: string[] | null;
  status?: string | undefined;
  /** Calls with one outcome category; [] matches nothing. */
  outcome?: OutcomeCondition[] | undefined;
  campaign?: string | undefined;
  minLengthSec?: number | undefined;
  hasStatus?: boolean | undefined;
};

export type SyncRunRecord = {
  id: number;
  job: string;
  startedAt: Date;
  finishedAt: Date | null;
  status: SyncRunStatus;
  rowsWritten: number;
  error: string | null;
  notes: string | null;
};

/** One stored hour (agent_hour_stats): CUMULATIVE day totals at the last reading of the hour. */
export type HourStatRecord = {
  vicidialUser: string;
  statDate: string;
  hour: number;
  calls: number;
  loggedInSec: number;
  talkSec: number;
  pauseSec: number;
  waitSec: number;
  dispoSec: number;
  deadSec: number;
};

/** A live-floor reading as the metrics read it. */
export type ReadingRecord = {
  vicidialUser: string;
  takenAt: Date;
  status: string;
  pauseCode: string | null;
  campaignId: string | null;
};

/** The lead fields the api shows (personal data: masked by permission). */
export type LeadRecord = {
  leadId: string;
  listId: string | null;
  status: string | null;
  phone: string | null;
  vendorLeadCode: string | null;
  sourceId: string | null;
  firstName: string | null;
  lastName: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  email: string | null;
  calledCount: number | null;
  lastLocalCallTime: Date | null;
  entryDate: Date | null;
};

/** One phone_number_log row (lead_calls). */
export type LeadCallRecord = {
  phone: string;
  callDate: Date;
  vicidialUser: string;
  callStatus: string | null;
  lengthSec: number | null;
  hangupReason: string | null;
  listId: string | null;
};

export type CallbackRecord = {
  leadId: string;
  callbackAt: Date;
  vicidialUser: string | null;
  status: string | null;
  comments: string | null;
};

/** A lead's current status (newest of lead_all_info and lead_status_search) and its phone. */
export type LeadState = { status: string | null; phone: string | null };

/** call_dispo_report counts, one row per day, campaign and status. */
export type DispoCountRecord = { statDate: string; campaignId: string; status: string; count: number };

export type Window = { skip: number; take: number };
export type Found<T> = { items: T[]; total: number };

export interface ReadStore {
  /** VICIdial users whose user group is `team`. */
  teamMembers(team: string): Promise<string[]>;
  /** By VICIdial user. */
  agents(users: string[] | null): Promise<AgentRecord[]>;
  /** The newest live floor reading, of any agent. */
  latestSnapshotAt(): Promise<Date | null>;
  /** Readings with since <= takenAt <= until. */
  snapshots(users: string[] | null, since: Date, until: Date): Promise<SnapshotRecord[]>;
  /** Days "YYYY-MM-DD", both included; by day, then agent. */
  dailyStats(fromDay: string, toDay: string, users: string[] | null): Promise<DailyStatRecord[]>;
  /** Newest first. */
  calls(filter: CallFilter, window: Window): Promise<Found<CallRecord>>;
  call(recordingId: string): Promise<CallRecord | null>;
  /** Other calls to the same phone, newest first. */
  callsToPhone(phone: string, users: string[] | null, exceptRecordingId: string, take: number): Promise<CallRecord[]>;
  statusMappings(): Promise<OutcomeMapping[]>;
  /** Every outcome category, active or not, by sortOrder then name. */
  outcomeCategories(): Promise<OutcomeCategoryOption[]>;
  statusNames(): Promise<Map<string, string | null>>;
  lastRun(job: string): Promise<SyncRunRecord | null>;
  /**
   * The newest run of each job (only successful runs with status "success"), in ONE query.
   * Jobs without a run are missing from the map.
   */
  latestRuns(jobs: readonly string[], status?: "success"): Promise<Map<string, SyncRunRecord>>;
  lastSuccess(job: string): Promise<SyncRunRecord | null>;
  /** Newest first. */
  syncRuns(filter: { job?: string | undefined; status?: SyncRunStatus | undefined }, window: Window): Promise<Found<SyncRunRecord>>;

  // --- Task 05 ---
  /** agent_hour_stats of days fromDay..toDay (both included). */
  hourStats(fromDay: string, toDay: string, users: string[] | null): Promise<HourStatRecord[]>;
  /** Every call of the filter (no paging), oldest first. For metrics and CSV. */
  allCalls(filter: CallFilter, limit: number): Promise<CallRecord[]>;
  /**
   * Live-floor readings with since <= takenAt < until, sorted by agent then time, in batches
   * (a long range never sits in memory at once).
   */
  readings(users: string[] | null, since: Date, until: Date): AsyncIterable<ReadingRecord[]>;
  lead(leadId: string): Promise<LeadRecord | null>;
  /** Log rows of these phones, newest first. */
  leadCalls(phones: string[]): Promise<LeadCallRecord[]>;
  /** Our calls of a lead, newest first. */
  callsOfLead(leadId: string): Promise<CallRecord[]>;
  /** A lead's callbacks, newest callback time first. */
  callbacksOfLead(leadId: string): Promise<CallbackRecord[]>;
  /** Callbacks with callbackAt >= since. */
  callbacksSince(since: Date): Promise<CallbackRecord[]>;
  leadStates(leadIds: string[]): Promise<Map<string, LeadState>>;
  /** Stored values of these settings keys (missing = not stored). */
  settingValues(keys: string[]): Promise<Map<string, unknown>>;
  dispoCounts(fromDay: string, toDay: string): Promise<DispoCountRecord[]>;
  /** Calls per status (calls with a status) started in [start, end). */
  callStatusCounts(start: Date, end: Date): Promise<Map<string, number>>;
  /** Start times of a job's runs with this status since `since`. */
  runStarts(job: string, status: SyncRunStatus, since: Date): Promise<Date[]>;
}

/** How many readings one batch holds. */
export const READING_BATCH = 20_000;

const userFilter = (users: string[] | null) => (users === null ? {} : { vicidialUser: { in: users } });

/** agent_daily_stats.stat_date is a `date`: Prisma reads and writes it as midnight UTC. */
const dbDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);

const CALL_SELECT = {
  recordingId: true,
  vicidialUser: true,
  leadId: true,
  phone: true,
  startedAt: true,
  durationSec: true,
  campaignId: true,
  listId: true,
  status: true,
  callLengthSec: true,
  hangupReason: true,
} satisfies Prisma.CallSelect;

const CALL_ORDER = [{ startedAt: "desc" }, { recordingId: "desc" }] satisfies Prisma.CallOrderByWithRelationInput[];

const SYNC_RUN_SELECT = {
  id: true,
  job: true,
  startedAt: true,
  finishedAt: true,
  status: true,
  rowsWritten: true,
  error: true,
  notes: true,
} satisfies Prisma.SyncRunSelect;

function outcomeWhere(condition: OutcomeCondition): Prisma.CallWhereInput {
  if ("campaignIn" in condition) return { status: condition.status, campaignId: { in: condition.campaignIn } };
  if (condition.campaignNotIn.length === 0) return { status: condition.status };
  // SQL `NOT IN` never matches NULL, but a call without a campaign falls under "*".
  return { status: condition.status, OR: [{ campaignId: null }, { campaignId: { notIn: condition.campaignNotIn } }] };
}

function callWhere(filter: CallFilter): Prisma.CallWhereInput {
  const and: Prisma.CallWhereInput[] = [{ startedAt: { gte: filter.start, lt: filter.end } }, userFilter(filter.users)];
  if (filter.status !== undefined) and.push({ status: filter.status });
  if (filter.campaign !== undefined) and.push({ campaignId: filter.campaign });
  if (filter.minLengthSec !== undefined) and.push({ durationSec: { gte: filter.minLengthSec } });
  if (filter.hasStatus !== undefined) and.push({ status: filter.hasStatus ? { not: null } : null });
  if (filter.outcome !== undefined) and.push({ OR: filter.outcome.map(outcomeWhere) });
  return { AND: and };
}

const LEAD_SELECT = {
  leadId: true,
  listId: true,
  status: true,
  phone: true,
  vendorLeadCode: true,
  sourceId: true,
  firstName: true,
  lastName: true,
  address1: true,
  address2: true,
  city: true,
  state: true,
  postalCode: true,
  email: true,
  calledCount: true,
  lastLocalCallTime: true,
  entryDate: true,
} satisfies Prisma.LeadSelect;

const SYNC_STATUSES = new Set(["running", "success", "failed"]);

/** A timestamp from a raw query: a Date, or ISO text if the driver gives text. */
const asDate = (value: unknown): Date | null | undefined => {
  if (value === null) return null;
  if (value instanceof Date) return value;
  if (typeof value === "string") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
  return undefined;
};

/** Checks a raw sync_runs row (database answers are checked too). */
export function parseSyncRunRow(row: unknown): SyncRunRecord {
  const raw = row as Record<string, unknown> | null;
  const r: Record<string, unknown> | null =
    raw && typeof raw === "object"
      ? { ...raw, startedAt: asDate(raw.startedAt), finishedAt: asDate(raw.finishedAt), id: Number(raw.id), rowsWritten: Number(raw.rowsWritten) }
      : null;
  const textOrNull = (v: unknown) => v === null || typeof v === "string";
  const ok =
    r !== null &&
    typeof r === "object" &&
    Number.isInteger(r.id) &&
    typeof r.job === "string" &&
    r.startedAt instanceof Date &&
    (r.finishedAt === null || r.finishedAt instanceof Date) &&
    typeof r.status === "string" &&
    SYNC_STATUSES.has(r.status) &&
    Number.isInteger(r.rowsWritten) &&
    textOrNull(r.error) &&
    textOrNull(r.notes);
  if (!ok) throw new Error("sync_runs query returned an unexpected row");
  return r as unknown as SyncRunRecord;
}

export function createPrismaReadStore(db: PrismaClient): ReadStore {
  return {
    async teamMembers(team) {
      const rows = await db.agent.findMany({ where: { userGroup: team }, select: { vicidialUser: true } });
      return rows.map((row) => row.vicidialUser);
    },

    agents(users) {
      return db.agent.findMany({
        where: userFilter(users),
        select: { vicidialUser: true, fullName: true, userGroup: true, active: true, lastSeenAt: true },
        orderBy: { vicidialUser: "asc" },
      });
    },

    async latestSnapshotAt() {
      const row = await db.agentStatusSnapshot.findFirst({ orderBy: { takenAt: "desc" }, select: { takenAt: true } });
      return row?.takenAt ?? null;
    },

    snapshots(users, since, until) {
      return db.agentStatusSnapshot.findMany({
        where: { ...userFilter(users), takenAt: { gte: since, lte: until } },
        select: { vicidialUser: true, takenAt: true, campaignId: true, status: true, pauseCode: true, callsToday: true },
      });
    },

    async dailyStats(fromDay, toDay, users) {
      const rows = await db.agentDailyStat.findMany({
        where: { ...userFilter(users), statDate: { gte: dbDate(fromDay), lte: dbDate(toDay) } },
        select: {
          vicidialUser: true,
          statDate: true,
          calls: true,
          loggedInSec: true,
          talkSec: true,
          pauseSec: true,
          waitSec: true,
          dispoSec: true,
          deadSec: true,
        },
        orderBy: [{ statDate: "asc" }, { vicidialUser: "asc" }],
      });
      return rows.map((row) => ({ ...row, statDate: dayOf(row.statDate) }));
    },

    async calls(filter, { skip, take }) {
      if (filter.outcome?.length === 0 || filter.users?.length === 0) return { items: [], total: 0 };
      const where = callWhere(filter);
      const [items, total] = await Promise.all([
        db.call.findMany({ where, select: CALL_SELECT, orderBy: CALL_ORDER, skip, take }),
        db.call.count({ where }),
      ]);
      return { items, total };
    },

    call(recordingId) {
      return db.call.findUnique({ where: { recordingId }, select: CALL_SELECT });
    },

    async callsToPhone(phone, users, exceptRecordingId, take) {
      if (users?.length === 0) return [];
      return db.call.findMany({
        where: { phone, recordingId: { not: exceptRecordingId }, ...userFilter(users) },
        select: CALL_SELECT,
        orderBy: CALL_ORDER,
        take,
      });
    },

    async statusMappings() {
      const rows = await db.statusMapping.findMany({
        select: {
          status: true,
          campaignId: true,
          outcomeCategory: { select: { key: true, name: true, color: true, isSuccess: true } },
        },
      });
      return rows.map((row) => ({ status: row.status, campaignId: row.campaignId, category: row.outcomeCategory }));
    },

    outcomeCategories() {
      return db.outcomeCategory.findMany({
        select: { key: true, name: true, color: true, isSuccess: true, active: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      });
    },

    async statusNames() {
      const rows = await db.vicidialStatus.findMany({ select: { status: true, name: true } });
      return new Map(rows.map((row) => [row.status, row.name]));
    },

    lastRun(job) {
      return db.syncRun.findFirst({ where: { job }, orderBy: { startedAt: "desc" }, select: SYNC_RUN_SELECT });
    },

    lastSuccess(job) {
      return db.syncRun.findFirst({
        where: { job, status: "success" },
        orderBy: { startedAt: "desc" },
        select: SYNC_RUN_SELECT,
      });
    },

    async hourStats(fromDay, toDay, users) {
      const rows = await db.agentHourStat.findMany({
        where: { ...userFilter(users), statDate: { gte: dbDate(fromDay), lte: dbDate(toDay) } },
        select: {
          vicidialUser: true,
          statDate: true,
          hour: true,
          calls: true,
          loggedInSec: true,
          talkSec: true,
          pauseSec: true,
          waitSec: true,
          dispoSec: true,
          deadSec: true,
        },
        orderBy: [{ vicidialUser: "asc" }, { statDate: "asc" }, { hour: "asc" }],
      });
      return rows.map((row) => ({ ...row, statDate: dayOf(row.statDate) }));
    },

    async allCalls(filter, limit) {
      if (filter.outcome?.length === 0 || filter.users?.length === 0) return [];
      return db.call.findMany({
        where: callWhere(filter),
        select: CALL_SELECT,
        orderBy: [{ startedAt: "asc" }, { recordingId: "asc" }],
        take: limit,
      });
    },

    async *readings(users, since, until) {
      if (users?.length === 0) return;
      let cursor: { vicidialUser: string; takenAt: Date } | null = null;
      for (;;) {
        const batch: ReadingRecord[] = await db.agentStatusSnapshot.findMany({
          where: { ...userFilter(users), takenAt: { gte: since, lt: until } },
          select: { vicidialUser: true, takenAt: true, status: true, pauseCode: true, campaignId: true },
          orderBy: [{ vicidialUser: "asc" }, { takenAt: "asc" }],
          take: READING_BATCH,
          ...(cursor ? { cursor: { vicidialUser_takenAt: cursor }, skip: 1 } : {}),
        });
        if (batch.length > 0) yield batch;
        if (batch.length < READING_BATCH) return;
        const last = batch.at(-1)!;
        cursor = { vicidialUser: last.vicidialUser, takenAt: last.takenAt };
      }
    },

    lead(leadId) {
      return db.lead.findUnique({ where: { leadId }, select: LEAD_SELECT });
    },

    async leadCalls(phones) {
      const unique = [...new Set(phones)];
      if (unique.length === 0) return [];
      return db.leadCall.findMany({
        where: { phone: { in: unique } },
        select: {
          phone: true,
          callDate: true,
          vicidialUser: true,
          callStatus: true,
          lengthSec: true,
          hangupReason: true,
          listId: true,
        },
        orderBy: [{ callDate: "desc" }, { vicidialUser: "asc" }],
      });
    },

    callsOfLead(leadId) {
      return db.call.findMany({ where: { leadId }, select: CALL_SELECT, orderBy: CALL_ORDER });
    },

    callbacksOfLead(leadId) {
      return db.callback.findMany({
        where: { leadId },
        select: { leadId: true, callbackAt: true, vicidialUser: true, status: true, comments: true },
        orderBy: { callbackAt: "desc" },
      });
    },

    callbacksSince(since) {
      return db.callback.findMany({
        where: { callbackAt: { gte: since } },
        select: { leadId: true, callbackAt: true, vicidialUser: true, status: true, comments: true },
        orderBy: { callbackAt: "asc" },
      });
    },

    async leadStates(leadIds) {
      const unique = [...new Set(leadIds)];
      const states = new Map<string, LeadState>();
      if (unique.length === 0) return states;
      const [leads, hits] = await Promise.all([
        db.lead.findMany({ where: { leadId: { in: unique } }, select: { leadId: true, status: true, phone: true, syncedAt: true } }),
        db.leadStatusHit.findMany({
          where: { leadId: { in: unique } },
          select: { leadId: true, currentStatus: true, phone: true, syncedAt: true },
          orderBy: { syncedAt: "desc" },
        }),
      ]);
      // The newest reading of each lead wins (lead_all_info or lead_status_search).
      const newest = new Map<string, { status: string | null; phone: string | null; at: number }>();
      const offer = (leadId: string, status: string | null, phone: string | null, at: Date) => {
        const old = newest.get(leadId);
        if (!old || at.getTime() > old.at) newest.set(leadId, { status, phone: phone ?? old?.phone ?? null, at: at.getTime() });
        else if (old.phone === null && phone !== null) old.phone = phone;
      };
      for (const lead of leads) offer(lead.leadId, lead.status, lead.phone, lead.syncedAt);
      for (const hit of hits) offer(hit.leadId, hit.currentStatus, hit.phone, hit.syncedAt);
      for (const [leadId, { status, phone }] of newest) states.set(leadId, { status, phone });
      return states;
    },

    async settingValues(keys) {
      const rows = await db.setting.findMany({ where: { key: { in: keys } }, select: { key: true, value: true } });
      return new Map(rows.map((row) => [row.key, row.value as unknown]));
    },

    async dispoCounts(fromDay, toDay) {
      const rows = await db.dispoReportCount.findMany({
        where: { statDate: { gte: dbDate(fromDay), lte: dbDate(toDay) } },
        select: { statDate: true, campaignId: true, status: true, count: true },
      });
      return rows.map((row) => ({ ...row, statDate: dayOf(row.statDate) }));
    },

    async callStatusCounts(start, end) {
      const groups = await db.call.groupBy({
        by: ["status"],
        where: { startedAt: { gte: start, lt: end }, status: { not: null } },
        _count: { _all: true },
      });
      return new Map(groups.flatMap((g) => (g.status === null ? [] : [[g.status, g._count._all] as const])));
    },

    async runStarts(job, status, since) {
      const rows = await db.syncRun.findMany({
        where: { job, status, startedAt: { gte: since } },
        select: { startedAt: true },
        orderBy: { startedAt: "asc" },
      });
      return rows.map((row) => row.startedAt);
    },

    async latestRuns(jobs, status) {
      if (jobs.length === 0) return new Map();
      // DISTINCT ON keeps the first row per job in the ORDER BY: the newest. The (job, started_at)
      // index makes it cheap; Prisma's own `distinct` would read every run into memory.
      const rows = await db.$queryRaw<unknown[]>(Prisma.sql`
        SELECT DISTINCT ON ("job") "id", "job", "started_at" AS "startedAt", "finished_at" AS "finishedAt",
               "status"::text AS "status", "rows_written" AS "rowsWritten", "error", "notes"
        FROM "sync_runs"
        WHERE "job" IN (${Prisma.join(jobs.map((job) => Prisma.sql`${job}::text`))})
          ${status ? Prisma.sql`AND "status" = 'success'` : Prisma.empty}
        ORDER BY "job", "started_at" DESC, "id" DESC`);
      return new Map(rows.map(parseSyncRunRow).map((run) => [run.job, run]));
    },

    async syncRuns({ job, status }, { skip, take }) {
      const where: Prisma.SyncRunWhereInput = { ...(job ? { job } : {}), ...(status ? { status } : {}) };
      const [items, total] = await Promise.all([
        db.syncRun.findMany({
          where,
          select: SYNC_RUN_SELECT,
          orderBy: [{ startedAt: "desc" }, { id: "desc" }],
          skip,
          take,
        }),
        db.syncRun.count({ where }),
      ]);
      return { items, total };
    },
  };
}
