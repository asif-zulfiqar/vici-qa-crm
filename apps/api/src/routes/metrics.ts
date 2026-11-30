// Metrics (Task 05): every per-agent measure per hour, day, week or month.
//   GET /api/metrics/agents         agents.view | agents.view_own   MetricsAgentsResponse
//   GET /api/metrics/talk-scatter   agents.view                     MetricsTalkScatterResponse
//   GET /api/metrics/pauses         agents.view | agents.view_own   MetricsPausesResponse
//   GET /api/metrics/dispositions   calls.view                      MetricsDispositionsResponse
//   GET /api/metrics/timesheet      agents.view | hr.view           MetricsTimesheetResponse
//   GET /api/metrics/logged-in      agents.view                     MetricsLoggedInResponse
//   GET /api/metrics/results        transfers.view                  MetricsResultsResponse
// Query: from, to (Eastern days, at most 93; period=hour at most 7), period, agent, team,
// campaign; format=csv (with reports.export) for a file.
//
// Where the numbers come from:
//   times (calls, talk, pause, wait, dispo, dead, logged in): agent_daily_stats; per hour from
//     agent_hour_stats (differences). VICIdial gives them per agent, not per campaign, so a
//     `campaign` filter keeps the agents with calls in that campaign but not split their time.
//   numbers dialed, dispositions, results: our calls table.
//   pause codes, time in DISPO, first / last seen: live-floor readings (lib/spans.ts).
import { z } from "zod";
import { NON_CONTACT_CATEGORY_KEYS } from "@vici/db";
import {
  vicidialBucket,
  vicidialDayBucket,
  vicidialDayCount,
  vicidialTimeOnDay,
  type AgentMetricRow,
  type AgentMetricTotal,
  type AgentTimes,
  type Bucket,
  type MetricPeriod,
  type MetricsAgentsResponse,
  type MetricsDispositionsResponse,
  type MetricsLoggedInResponse,
  type MetricsPausesResponse,
  type MetricsResultsResponse,
  type MetricsTalkScatterResponse,
  type MetricsTimesheetResponse,
  type OutcomeCount,
  type OutcomeRef,
  type PauseCodeSeconds,
  type StatusCount,
} from "@vici/shared";
import type { Request, Response } from "express";
import type { Access } from "@vici/db";
import { badRequest } from "../http/errors";
import type { RouteRegistrar } from "../http/route";
import { parseInput } from "../http/validate";
import { agentScope, agentStatsScope, intersectUsers, type AgentScope } from "../lib/agent-scope";
import { csvFileName, sendCsv, timeCells, timeHeader, type CsvTable, type CsvValue } from "../lib/csv";
import { wantsCsv } from "../lib/export";
import { addTimes, agentValues, averageTimes, hourValues, resultValues, timesOf, ZERO_TIMES } from "../lib/metrics";
import { addDayRange, checkDayRange, dayRangeFields, iso, text, type DayRange } from "../lib/query";
import { createOutcomeResolver } from "../lib/resolve-outcome";
import { createSpanBuilder, SPAN_MAX_GAP_MS, type Span } from "../lib/spans";
import type { CallRecord, ReadStore } from "../services/read-store";
import { allowedUsers } from "../services/scope";
import type { DataDeps } from "./data-deps";

export const MAX_HOUR_RANGE_DAYS = 7;
/** More calls than this in one metrics request -> 400 (choose a smaller range). */
export const MAX_METRIC_CALLS = 200_000;

const PERIODS = ["hour", "day", "week", "month"] as const satisfies readonly MetricPeriod[];

const filterFields = { agent: text.optional(), team: text.optional(), campaign: text.optional() };

function checkHourRange(value: { from: string; to?: string | undefined; period?: string }, ctx: z.RefinementCtx) {
  if (value.period !== "hour") return;
  const to = value.to ?? value.from;
  try {
    if (vicidialDayCount(value.from, to) > MAX_HOUR_RANGE_DAYS)
      ctx.addIssue({ code: "custom", path: ["period"], message: `period=hour needs a range of at most ${MAX_HOUR_RANGE_DAYS} days` });
  } catch {
    // bad days are already reported by the day fields
  }
}

const metricsQuery = z
  .object({ ...dayRangeFields, period: z.enum(PERIODS).default("day"), ...filterFields })
  .superRefine((value, ctx) => {
    checkDayRange(value, ctx);
    checkHourRange(value, ctx);
  })
  .transform(addDayRange);

const rangeQuery = z
  .object({ ...dayRangeFields, ...filterFields })
  .superRefine(checkDayRange)
  .transform(addDayRange);

const loggedInQuery = z
  .object({ ...dayRangeFields, period: z.enum(["day", "month"]).default("day"), agent: text.optional(), team: text.optional() })
  .superRefine(checkDayRange)
  .transform(addDayRange);

/** A bucket key -> its value, kept with the bucket's label and start; sorted by start. */
class BucketMap<V> {
  private readonly items = new Map<string, { bucket: Bucket; start: number; value: V }>();
  constructor(private readonly make: () => V) {}
  get(key: string, bucket: { bucket: string; start: Date }): V {
    let item = this.items.get(key);
    if (!item) {
      item = { bucket: { bucket: bucket.bucket, start: iso(bucket.start) }, start: bucket.start.getTime(), value: this.make() };
      this.items.set(key, item);
    } else if (bucket.start.getTime() < item.start) {
      // The DST hour that happens twice: keep the earlier start.
      item.start = bucket.start.getTime();
      item.bucket.start = iso(bucket.start);
    }
    return item.value;
  }
  sorted(): { key: string; bucket: Bucket; value: V }[] {
    return [...this.items.entries()]
      .sort(([ka, a], [kb, b]) => a.start - b.start || ka.localeCompare(kb))
      .map(([key, item]) => ({ key, bucket: item.bucket, value: item.value }));
  }
}

const momentBucket = (date: Date, period: MetricPeriod) => vicidialBucket(date, period);

const dayBucket = (day: string, period: Exclude<MetricPeriod, "hour">) => vicidialDayBucket(day, period);

const hourBucket = (day: string, hour: number) => ({
  bucket: `${day} ${String(hour).padStart(2, "0")}:00`,
  start: vicidialTimeOnDay(day, hour),
});

async function namesOf(store: ReadStore, users: Iterable<string>): Promise<Map<string, string | null>> {
  const list = [...new Set(users)];
  if (list.length === 0) return new Map();
  return new Map((await store.agents(list)).map((a) => [a.vicidialUser, a.fullName]));
}

async function callsFor(store: ReadStore, range: DayRange, users: string[] | null, campaign: string | undefined): Promise<CallRecord[]> {
  const calls = await store.allCalls({ start: range.start, end: range.end, users, campaign }, MAX_METRIC_CALLS + 1);
  if (calls.length > MAX_METRIC_CALLS) throw badRequest(`more than ${MAX_METRIC_CALLS} calls in this range; choose a smaller range`);
  return calls;
}

/** The users a metrics request covers, with `campaign` = only agents with calls in it. */
async function metricUsers(
  store: ReadStore,
  scope: AgentScope,
  q: { agent?: string | undefined; team?: string | undefined; campaign?: string | undefined } & DayRange,
): Promise<string[] | null> {
  const users = await allowedUsers(store, scope, { agent: q.agent, team: q.team });
  if (q.campaign === undefined || users?.length === 0) return users;
  const calls = await callsFor(store, q, users, q.campaign);
  return intersectUsers(users, [...new Set(calls.map((c) => c.vicidialUser))]);
}

/**
 * Walks the live-floor readings of the range and hands every span that STARTS in the range
 * (with its campaign filter) to `onSpan`. Readings up to 2 minutes after the range close the
 * last spans.
 */
async function forEachSpan(
  store: ReadStore,
  users: string[] | null,
  range: DayRange,
  campaign: string | undefined,
  onSpan: (span: Span) => void,
): Promise<void> {
  if (users?.length === 0) return;
  const builder = createSpanBuilder((span) => {
    if (span.takenAt >= range.end) return;
    if (campaign !== undefined && span.campaignId !== campaign) return;
    onSpan(span);
  });
  for await (const batch of store.readings(users, range.start, new Date(range.end.getTime() + SPAN_MAX_GAP_MS))) {
    for (const reading of batch) builder.add(reading);
  }
}

const userBucketKey = (user: string, bucket: string) => `${user}\u0000${bucket}`;
const splitKey = (key: string) => key.split("\u0000") as [string, string];

/** JSON, or CSV when asked (format=csv). */
async function answer(req: Request, res: Response, access: Access, body: unknown, table: () => CsvTable, range?: { from: string; to: string }) {
  if (wantsCsv(req, access)) {
    const t = table();
    await sendCsv(res, t, csvFileName(t.name, range?.from, range?.to));
  } else {
    res.json(body);
  }
}

const TIME_COLUMNS = ["calls", "logged in (s)", "talk (s)", "pause (s)", "wait (s)", "dispo (s)", "dead (s)"];
const timeValues = (t: AgentTimes): CsvValue[] => [t.calls, t.loggedInSec, t.talkSec, t.pauseSec, t.waitSec, t.dispoSec, t.deadSec];
const round = (value: number | null, digits = 4) => (value === null ? null : Math.round(value * 10 ** digits) / 10 ** digits);

export function metricsRoutes(r: RouteRegistrar, { store }: DataDeps): void {
  // ------------------------------------------------------------------ agents
  r.get("/metrics/agents", ["agents.view", "agents.view_own"], async (req, res, { access }) => {
    const q = parseInput(metricsQuery, req.query, "query");
    const users = await metricUsers(store, agentStatsScope(access), q);
    const times = new BucketMap<Map<string, AgentTimes>>(() => new Map());
    const phones = new BucketMap<Map<string, Set<string>>>(() => new Map());

    if (users?.length !== 0) {
      if (q.period === "hour") {
        for (const row of hourValues(await store.hourStats(q.from, q.to, users))) {
          const bucket = hourBucket(row.statDate, row.hour);
          times.get(bucket.bucket, bucket).set(row.vicidialUser, timesOf(row));
        }
      } else {
        const period = q.period;
        for (const row of await store.dailyStats(q.from, q.to, users)) {
          const bucket = dayBucket(row.statDate, period);
          const perAgent = times.get(bucket.bucket, bucket);
          perAgent.set(row.vicidialUser, addTimes(perAgent.get(row.vicidialUser) ?? ZERO_TIMES, timesOf(row)));
        }
      }
      for (const call of await callsFor(store, q, users, q.campaign)) {
        if (call.phone === null) continue;
        const bucket = momentBucket(call.startedAt, q.period);
        const perAgent = phones.get(bucket.bucket, bucket);
        const set = perAgent.get(call.vicidialUser) ?? new Set<string>();
        set.add(call.phone);
        perAgent.set(call.vicidialUser, set);
      }
    }

    // Every bucket of either source, with both maps filled.
    const buckets = new BucketMap<{ times: Map<string, AgentTimes>; phones: Map<string, Set<string>> }>(() => ({
      times: new Map(),
      phones: new Map(),
    }));
    for (const { bucket, value } of times.sorted()) buckets.get(bucket.bucket, { bucket: bucket.bucket, start: new Date(bucket.start) }).times = value;
    for (const { bucket, value } of phones.sorted()) buckets.get(bucket.bucket, { bucket: bucket.bucket, start: new Date(bucket.start) }).phones = value;

    const allUsers = new Set<string>();
    for (const { value } of buckets.sorted()) for (const user of [...value.times.keys(), ...value.phones.keys()]) allUsers.add(user);
    const names = await namesOf(store, allUsers);

    const rows: AgentMetricRow[] = [];
    const totals: AgentMetricTotal[] = [];
    const teamAverage: AgentMetricTotal[] = [];
    for (const { bucket, value } of buckets.sorted()) {
      const bucketUsers = [...new Set([...value.times.keys(), ...value.phones.keys()])].sort();
      let total = { ...ZERO_TIMES };
      const allPhones = new Set<string>();
      let dialedSum = 0;
      for (const user of bucketUsers) {
        const t = value.times.get(user) ?? ZERO_TIMES;
        const dialed = value.phones.get(user)?.size ?? 0;
        rows.push({ vicidialUser: user, fullName: names.get(user) ?? null, ...bucket, ...agentValues(t, dialed) });
        total = addTimes(total, t);
        for (const phone of value.phones.get(user) ?? []) allPhones.add(phone);
        dialedSum += dialed;
      }
      const agents = bucketUsers.filter((user) => (value.times.get(user)?.loggedInSec ?? 0) > 0).length;
      totals.push({ ...bucket, agents, ...agentValues(total, allPhones.size) });
      teamAverage.push({ ...bucket, agents, ...agentValues(averageTimes(total, agents), agents > 0 ? dialedSum / agents : 0) });
    }

    const body: MetricsAgentsResponse = { from: q.from, to: q.to, period: q.period, rows, totals, teamAverage };
    await answer(
      req,
      res,
      access,
      body,
      () => ({
        name: "agent-metrics",
        header: ["bucket", "agent", "name", ...TIME_COLUMNS, "numbers dialed", "talk per call (s)", "talk share", "pause share", "wait share"],
        rows: rows.map((row) => [
          row.bucket,
          row.vicidialUser,
          row.fullName,
          ...timeValues(row),
          row.numbersDialed,
          round(row.talkPerCallSec, 1),
          round(row.talkShare),
          round(row.pauseShare),
          round(row.waitShare),
        ]),
      }),
      q,
    );
  });

  // ------------------------------------------------------------ talk scatter
  r.get("/metrics/talk-scatter", "agents.view", async (req, res, { access }) => {
    const q = parseInput(rangeQuery, req.query, "query");
    const users = await metricUsers(store, agentScope(access), q);
    const perAgent = new Map<string, AgentTimes>();
    if (users?.length !== 0)
      for (const row of await store.dailyStats(q.from, q.to, users))
        perAgent.set(row.vicidialUser, addTimes(perAgent.get(row.vicidialUser) ?? ZERO_TIMES, timesOf(row)));
    const names = await namesOf(store, perAgent.keys());
    const points = [...perAgent.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([user, t]) => ({
        vicidialUser: user,
        fullName: names.get(user) ?? null,
        calls: t.calls,
        talkSec: t.talkSec,
        loggedInSec: t.loggedInSec,
        talkPerCallSec: t.calls > 0 ? t.talkSec / t.calls : null,
        talkPerLoggedInHourSec: t.loggedInSec > 0 ? (t.talkSec / t.loggedInSec) * 3600 : null,
      }));
    const body: MetricsTalkScatterResponse = { from: q.from, to: q.to, points };
    await answer(
      req,
      res,
      access,
      body,
      () => ({
        name: "talk-scatter",
        header: ["agent", "name", "calls", "talk (s)", "logged in (s)", "talk per call (s)", "talk per logged-in hour (s)"],
        rows: points.map((p) => [p.vicidialUser, p.fullName, p.calls, p.talkSec, p.loggedInSec, round(p.talkPerCallSec, 1), round(p.talkPerLoggedInHourSec, 1)]),
      }),
      q,
    );
  });

  // ------------------------------------------------------------------ pauses
  r.get("/metrics/pauses", ["agents.view", "agents.view_own"], async (req, res, { access }) => {
    const q = parseInput(metricsQuery, req.query, "query");
    const users = await allowedUsers(store, agentStatsScope(access), { agent: q.agent, team: q.team });
    // bucket -> agent -> code -> seconds
    const buckets = new BucketMap<Map<string, Map<string | null, number>>>(() => new Map());
    await forEachSpan(store, users, q, q.campaign, (span) => {
      if (span.status !== "PAUSED") return;
      const bucket = momentBucket(span.takenAt, q.period);
      const perAgent = buckets.get(bucket.bucket, bucket);
      const codes = perAgent.get(span.vicidialUser) ?? new Map<string | null, number>();
      codes.set(span.pauseCode, (codes.get(span.pauseCode) ?? 0) + span.seconds);
      perAgent.set(span.vicidialUser, codes);
    });

    const byCode = (codes: Map<string | null, number>): PauseCodeSeconds[] =>
      [...codes.entries()]
        .map(([code, seconds]) => ({ code, seconds }))
        .sort((a, b) => b.seconds - a.seconds || (a.code ?? "￿").localeCompare(b.code ?? "￿"));
    const sum = (codes: Map<string | null, number>) => [...codes.values()].reduce((a, b) => a + b, 0);

    const allCodes = new Set<string | null>();
    const allUsers = new Set<string>();
    for (const { value } of buckets.sorted())
      for (const [user, codes] of value) {
        allUsers.add(user);
        for (const code of codes.keys()) allCodes.add(code);
      }
    const names = await namesOf(store, allUsers);
    const rows: MetricsPausesResponse["rows"] = [];
    const totals: MetricsPausesResponse["totals"] = [];
    for (const { bucket, value } of buckets.sorted()) {
      const bucketTotal = new Map<string | null, number>();
      for (const [user, codes] of [...value.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        rows.push({ vicidialUser: user, fullName: names.get(user) ?? null, ...bucket, totalSec: sum(codes), byCode: byCode(codes) });
        for (const [code, seconds] of codes) bucketTotal.set(code, (bucketTotal.get(code) ?? 0) + seconds);
      }
      totals.push({ ...bucket, totalSec: sum(bucketTotal), byCode: byCode(bucketTotal) });
    }
    const codes = [...allCodes].sort((a, b) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b)));
    const body: MetricsPausesResponse = { from: q.from, to: q.to, period: q.period, codes, rows, totals };
    await answer(
      req,
      res,
      access,
      body,
      () => ({
        name: "pauses",
        header: ["bucket", "agent", "name", "total (s)", ...codes.map((c) => `${c ?? "(no code)"} (s)`)],
        rows: rows.map((row) => [
          row.bucket,
          row.vicidialUser,
          row.fullName,
          row.totalSec,
          ...codes.map((code) => row.byCode.find((b) => b.code === code)?.seconds ?? 0),
        ]),
      }),
      q,
    );
  });

  // ------------------------------------------------------------ dispositions
  r.get("/metrics/dispositions", "calls.view", async (req, res, { access }) => {
    const q = parseInput(metricsQuery, req.query, "query");
    const users = await allowedUsers(store, agentScope(access), { agent: q.agent, team: q.team });
    type Acc = { statuses: Map<string | null, number>; outcomes: Map<string, { outcome: OutcomeRef | null; calls: number }>; calls: number; dispoSec: number };
    const make = (): Acc => ({ statuses: new Map(), outcomes: new Map(), calls: 0, dispoSec: 0 });
    const buckets = new BucketMap<Map<string, Acc>>(() => new Map());
    const accOf = (user: string, bucket: { bucket: string; start: Date }) => {
      const perAgent = buckets.get(bucket.bucket, bucket);
      const acc = perAgent.get(user) ?? make();
      perAgent.set(user, acc);
      return acc;
    };

    const [mappings, statusNames] = await Promise.all([store.statusMappings(), store.statusNames()]);
    const outcomeOf = createOutcomeResolver(mappings);
    if (users?.length !== 0) {
      for (const call of await callsFor(store, q, users, q.campaign)) {
        const acc = accOf(call.vicidialUser, momentBucket(call.startedAt, q.period));
        acc.calls++;
        acc.statuses.set(call.status, (acc.statuses.get(call.status) ?? 0) + 1);
        const outcome = outcomeOf(call.status, call.campaignId);
        const key = outcome?.key ?? "\u0000none";
        const entry = acc.outcomes.get(key) ?? { outcome, calls: 0 };
        entry.calls++;
        acc.outcomes.set(key, entry);
      }
    }
    await forEachSpan(store, users, q, q.campaign, (span) => {
      if (span.status === "DISPO") accOf(span.vicidialUser, momentBucket(span.takenAt, q.period)).dispoSec += span.seconds;
    });

    const statusList = (statuses: Map<string | null, number>): StatusCount[] =>
      [...statuses.entries()]
        .map(([status, calls]) => ({ status, statusName: status === null ? null : (statusNames.get(status) ?? null), calls }))
        .sort((a, b) => b.calls - a.calls || (a.status ?? "￿").localeCompare(b.status ?? "￿"));
    const outcomeList = (outcomes: Map<string, { outcome: OutcomeRef | null; calls: number }>): OutcomeCount[] =>
      [...outcomes.values()].sort((a, b) => b.calls - a.calls || (a.outcome?.key ?? "￿").localeCompare(b.outcome?.key ?? "￿"));
    const merge = (into: Acc, from: Acc) => {
      into.calls += from.calls;
      into.dispoSec += from.dispoSec;
      for (const [s, n] of from.statuses) into.statuses.set(s, (into.statuses.get(s) ?? 0) + n);
      for (const [k, e] of from.outcomes) {
        const entry = into.outcomes.get(k) ?? { outcome: e.outcome, calls: 0 };
        entry.calls += e.calls;
        into.outcomes.set(k, entry);
      }
    };

    const allUsers = new Set<string>();
    for (const { value } of buckets.sorted()) for (const user of value.keys()) allUsers.add(user);
    const names = await namesOf(store, allUsers);
    const rows: MetricsDispositionsResponse["rows"] = [];
    const totals: MetricsDispositionsResponse["totals"] = [];
    for (const { bucket, value } of buckets.sorted()) {
      const total = make();
      for (const [user, acc] of [...value.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        rows.push({
          vicidialUser: user,
          fullName: names.get(user) ?? null,
          ...bucket,
          calls: acc.calls,
          byStatus: statusList(acc.statuses),
          byOutcome: outcomeList(acc.outcomes),
          dispoSec: acc.dispoSec,
        });
        merge(total, acc);
      }
      totals.push({ ...bucket, calls: total.calls, byStatus: statusList(total.statuses), byOutcome: outcomeList(total.outcomes), dispoSec: total.dispoSec });
    }
    const body: MetricsDispositionsResponse = { from: q.from, to: q.to, period: q.period, rows, totals };
    await answer(
      req,
      res,
      access,
      body,
      () => {
        const statuses = [...new Set(rows.flatMap((row) => row.byStatus.map((s) => s.status)))].sort((a, b) =>
          a === null ? 1 : b === null ? -1 : a.localeCompare(b),
        );
        return {
          name: "dispositions",
          header: ["bucket", "agent", "name", "calls", "dispo (s)", ...statuses.map((s) => s ?? "(no status)")],
          rows: rows.map((row) => [
            row.bucket,
            row.vicidialUser,
            row.fullName,
            row.calls,
            row.dispoSec,
            ...statuses.map((s) => row.byStatus.find((b) => b.status === s)?.calls ?? 0),
          ]),
        };
      },
      q,
    );
  });

  // --------------------------------------------------------------- timesheet
  r.get("/metrics/timesheet", ["agents.view", "hr.view"], async (req, res, { access }) => {
    const q = parseInput(rangeQuery, req.query, "query");
    const users = await allowedUsers(store, agentScope(access), { agent: q.agent, team: q.team });
    type Day = { first: Date | null; last: Date | null; loggedInSec: number };
    const days = new Map<string, Day>(); // key user + day
    const dayOf = (user: string, day: string) => {
      const key = userBucketKey(user, day);
      const entry = days.get(key) ?? { first: null, last: null, loggedInSec: 0 };
      days.set(key, entry);
      return entry;
    };
    if (users?.length !== 0) {
      for (const row of await store.dailyStats(q.from, q.to, users)) dayOf(row.vicidialUser, row.statDate).loggedInSec = row.loggedInSec;
      for await (const batch of store.readings(users, q.start, q.end)) {
        for (const reading of batch) {
          const entry = dayOf(reading.vicidialUser, vicidialBucket(reading.takenAt, "day").bucket);
          if (!entry.first || reading.takenAt < entry.first) entry.first = reading.takenAt;
          if (!entry.last || reading.takenAt > entry.last) entry.last = reading.takenAt;
        }
      }
    }
    const names = await namesOf(store, [...days.keys()].map((key) => splitKey(key)[0]));
    const rows = [...days.entries()]
      .map(([key, d]) => {
        const [user, day] = splitKey(key);
        return {
          vicidialUser: user,
          fullName: names.get(user) ?? null,
          day,
          firstSeenAt: d.first ? iso(d.first) : null,
          lastSeenAt: d.last ? iso(d.last) : null,
          loggedInSec: d.loggedInSec,
        };
      })
      .sort((a, b) => a.day.localeCompare(b.day) || a.vicidialUser.localeCompare(b.vicidialUser));
    const perAgent = new Map<string, { days: number; loggedInSec: number }>();
    for (const row of rows) {
      const t = perAgent.get(row.vicidialUser) ?? { days: 0, loggedInSec: 0 };
      t.days++;
      t.loggedInSec += row.loggedInSec;
      perAgent.set(row.vicidialUser, t);
    }
    const totals = [...perAgent.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([user, t]) => ({ vicidialUser: user, fullName: names.get(user) ?? null, ...t }));
    const body: MetricsTimesheetResponse = {
      from: q.from,
      to: q.to,
      rows,
      totals,
      grandTotal: {
        agents: totals.length,
        days: totals.reduce((s, t) => s + t.days, 0),
        loggedInSec: totals.reduce((s, t) => s + t.loggedInSec, 0),
      },
    };
    await answer(
      req,
      res,
      access,
      body,
      () => ({
        name: "timesheet",
        header: ["day", "agent", "name", ...timeHeader("first seen"), ...timeHeader("last seen"), "logged in (s)"],
        rows: rows.map((row) => [row.day, row.vicidialUser, row.fullName, ...timeCells(row.firstSeenAt), ...timeCells(row.lastSeenAt), row.loggedInSec]),
      }),
      q,
    );
  });

  // --------------------------------------------------------------- logged in
  r.get("/metrics/logged-in", "agents.view", async (req, res, { access }) => {
    const q = parseInput(loggedInQuery, req.query, "query");
    const users = await allowedUsers(store, agentScope(access), { agent: q.agent, team: q.team });
    const buckets = new BucketMap<Set<string>>(() => new Set());
    if (users?.length !== 0)
      for (const row of await store.dailyStats(q.from, q.to, users))
        if (row.loggedInSec > 0) {
          const bucket = dayBucket(row.statDate, q.period);
          buckets.get(bucket.bucket, bucket).add(row.vicidialUser);
        }
    const list = buckets.sorted().map(({ bucket, value }) => ({ ...bucket, agents: value.size, vicidialUsers: [...value].sort() }));
    const body: MetricsLoggedInResponse = { from: q.from, to: q.to, period: q.period, buckets: list };
    await answer(
      req,
      res,
      access,
      body,
      () => ({
        name: "logged-in",
        header: ["bucket", "agents logged in", "agents"],
        rows: list.map((b) => [b.bucket, b.agents, b.vicidialUsers.join(" ")]),
      }),
      q,
    );
  });

  // ----------------------------------------------------------------- results
  r.get("/metrics/results", "transfers.view", async (req, res, { access }) => {
    const q = parseInput(metricsQuery, req.query, "query");
    const users = await allowedUsers(store, agentScope(access), { agent: q.agent, team: q.team });
    const buckets = new BucketMap<Map<string, (OutcomeRef | null)[]>>(() => new Map());
    const outcomeOf = createOutcomeResolver(await store.statusMappings());
    if (users?.length !== 0)
      for (const call of await callsFor(store, q, users, q.campaign)) {
        const bucket = momentBucket(call.startedAt, q.period);
        const perAgent = buckets.get(bucket.bucket, bucket);
        const list = perAgent.get(call.vicidialUser) ?? [];
        list.push(outcomeOf(call.status, call.campaignId));
        perAgent.set(call.vicidialUser, list);
      }
    const rule = { nonContactKeys: new Set(NON_CONTACT_CATEGORY_KEYS) };
    const allUsers = new Set<string>();
    for (const { value } of buckets.sorted()) for (const user of value.keys()) allUsers.add(user);
    const names = await namesOf(store, allUsers);
    const rows: MetricsResultsResponse["rows"] = [];
    const totals: MetricsResultsResponse["totals"] = [];
    for (const { bucket, value } of buckets.sorted()) {
      const all: (OutcomeRef | null)[] = [];
      for (const [user, outcomes] of [...value.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        rows.push({ vicidialUser: user, fullName: names.get(user) ?? null, ...bucket, ...resultValues(outcomes, rule) });
        all.push(...outcomes);
      }
      totals.push({ ...bucket, ...resultValues(all, rule) });
    }
    const body: MetricsResultsResponse = { from: q.from, to: q.to, period: q.period, rows, totals };
    await answer(
      req,
      res,
      access,
      body,
      () => ({
        name: "results",
        header: ["bucket", "agent", "name", "calls", "successes", "contacts", "conversion"],
        rows: rows.map((row) => [row.bucket, row.vicidialUser, row.fullName, row.calls, row.successes, row.contacts, round(row.conversion)]),
      }),
      q,
    );
  });
}

