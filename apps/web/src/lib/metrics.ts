// Helpers for the metrics pages (Task 05 routes): bucket labels, the range rule of the hour
// period, and the table rows (agents, then the bucket's total and team average). Pure, tested.
import type {
  AgentMetricRow,
  AgentMetricTotal,
  AgentMetricValues,
  AgentRef,
  MetricPeriod,
} from "@vici/shared";
import { rangeDays, rangeError, type Filters } from "./filters";
import { formatDay, isDay } from "./time";

/** The API refuses longer ranges per hour (Task 05). */
export const MAX_HOUR_RANGE_DAYS = 7;

/** A message when the API would refuse this range for this period, else null. */
export function metricsRangeError(filters: Pick<Filters, "from" | "to" | "period">): string | null {
  if (filters.period === "hour" && rangeDays(filters) > MAX_HOUR_RANGE_DAYS) {
    return `Per hour works for at most ${MAX_HOUR_RANGE_DAYS} days. Pick a shorter range or another period.`;
  }
  return rangeError(filters);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 14 -> "2 PM", 0 -> "12 AM". */
function hourLabel(hour: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12} ${hour < 12 ? "AM" : "PM"}`;
}

/** "2026-11-25 14:00" -> { day, hour } or null. */
function parseHourBucket(bucket: string): { day: string; hour: number } | null {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}):00$/.exec(bucket);
  if (!m || !isDay(m[1]) || Number(m[2]) > 23) return null;
  return { day: m[1], hour: Number(m[2]) };
}

/** "2026-11" -> "Nov 2026", or null. */
function monthLabel(bucket: string): string | null {
  const m = /^(\d{4})-(\d{2})$/.exec(bucket);
  const month = m ? Number(m[2]) : 0;
  return m && month >= 1 && month <= 12 ? `${MONTHS[month - 1]} ${m[1]}` : null;
}

/**
 * A bucket in words (US Eastern): "Wed, Nov 25 · 2 PM", "Wed, Nov 25", "Week of Mon, Nov 23",
 * "Nov 2026". An unexpected label is shown as it came.
 */
export function formatBucket(bucket: string, period: MetricPeriod): string {
  switch (period) {
    case "hour": {
      const h = parseHourBucket(bucket);
      return h ? `${formatDay(h.day)} · ${hourLabel(h.hour)}` : bucket;
    }
    case "day":
      return isDay(bucket) ? formatDay(bucket) : bucket;
    case "week":
      return isDay(bucket) ? `Week of ${formatDay(bucket)}` : bucket;
    case "month":
      return monthLabel(bucket) ?? bucket;
  }
}

/** A short label for a chart axis: "2 PM" (or "Nov 25 2 PM" over several days), "Nov 25", "Nov 2026". */
export function shortBucket(bucket: string, period: MetricPeriod, severalDays: boolean): string {
  if (period === "month") return monthLabel(bucket) ?? bucket;
  if (period === "hour") {
    const h = parseHourBucket(bucket);
    if (!h) return bucket;
    return severalDays ? `${shortDay(h.day)} ${hourLabel(h.hour)}` : hourLabel(h.hour);
  }
  return isDay(bucket) ? shortDay(bucket) : bucket;
}

/** "2026-11-25" -> "Nov 25" */
function shortDay(day: string): string {
  return `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;
}

/** The day of a bucket, for a link to the agent page (hour and day buckets only). */
export function bucketDay(bucket: string, period: MetricPeriod): string | undefined {
  if (period === "day") return isDay(bucket) ? bucket : undefined;
  if (period === "hour") return parseHourBucket(bucket)?.day;
  return undefined;
}

/** The first column's header for a period. */
export function bucketHeader(period: MetricPeriod): string {
  return { hour: "Hour (ET)", day: "Day (ET)", week: "Week (ET)", month: "Month" }[period];
}

/** A share 0..1 as "42%"; null -> "—". */
export function formatShare(share: number | null | undefined): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return "—";
  return `${Math.round(share * 100)}%`;
}

/** A row of the agent metrics table: an agent, or the bucket's total or team average. */
export type MetricTableRow = AgentRef &
  AgentMetricValues & {
    kind: "agent" | "total" | "average";
    bucket: string;
    start: string;
    /** Agents with logged-in time (total and average rows only). */
    agents: number | null;
  };

/**
 * The table rows: per bucket (in time order) its agents, then "Total" and "Team average".
 * Rows of a bucket missing from totals (should not happen) still show.
 */
export function metricTableRows(
  rows: readonly AgentMetricRow[],
  totals: readonly AgentMetricTotal[],
  teamAverage: readonly AgentMetricTotal[],
): MetricTableRow[] {
  const starts = new Map<string, string>();
  for (const r of [...totals, ...rows]) if (!starts.has(r.bucket)) starts.set(r.bucket, r.start);
  const buckets = [...starts.keys()].sort((a, b) => Date.parse(starts.get(a)!) - Date.parse(starts.get(b)!));

  const out: MetricTableRow[] = [];
  for (const bucket of buckets) {
    for (const r of rows.filter((x) => x.bucket === bucket)) out.push({ ...r, kind: "agent", agents: null });
    const total = totals.find((t) => t.bucket === bucket);
    if (total) out.push({ ...total, kind: "total", vicidialUser: "", fullName: null });
    const average = teamAverage.find((t) => t.bucket === bucket);
    if (average) out.push({ ...average, kind: "average", vicidialUser: "", fullName: null });
  }
  return out;
}

/** One agent's time split over the whole range, for the utilisation chart. */
export type AgentUtilisation = AgentRef & {
  loggedInSec: number;
  talk: number;
  pause: number;
  wait: number;
  /** Dispo + dead. */
  other: number;
};

/**
 * Talk, pause, wait and the rest (dispo + dead) as shares of the logged-in time, per agent over
 * every bucket. Agents without logged-in time are left out (nothing to split). By agent id.
 */
export function utilisationByAgent(rows: readonly AgentMetricRow[]): AgentUtilisation[] {
  const sums = new Map<string, AgentRef & { login: number; talk: number; pause: number; wait: number; other: number }>();
  for (const r of rows) {
    const s = sums.get(r.vicidialUser) ?? { vicidialUser: r.vicidialUser, fullName: r.fullName, login: 0, talk: 0, pause: 0, wait: 0, other: 0 };
    s.login += r.loggedInSec;
    s.talk += r.talkSec;
    s.pause += r.pauseSec;
    s.wait += r.waitSec;
    s.other += r.dispoSec + r.deadSec;
    sums.set(r.vicidialUser, s);
  }
  return [...sums.values()]
    .filter((s) => s.login > 0)
    .sort((a, b) => a.vicidialUser.localeCompare(b.vicidialUser, "en", { numeric: true }))
    .map((s) => ({
      vicidialUser: s.vicidialUser,
      fullName: s.fullName,
      loggedInSec: s.login,
      talk: s.talk / s.login,
      pause: s.pause / s.login,
      wait: s.wait / s.login,
      other: s.other / s.login,
    }));
}


/** The unit of a time axis: minutes while the largest value is under 2 hours, else hours. */
export type TimeUnit = { unit: "min" | "h"; perSecond: number; label: string };

const MINUTES: TimeUnit = { unit: "min", perSecond: 1 / 60, label: "Minutes" };
const HOURS: TimeUnit = { unit: "h", perSecond: 1 / 3600, label: "Hours" };

export function timeUnit(maxSeconds: number): TimeUnit {
  return maxSeconds < 7200 ? MINUTES : HOURS;
}

/** Seconds in a time unit, one decimal: 5400 s -> 90 (min) or 1.5 (h). */
export function inUnit(seconds: number, unit: TimeUnit): number {
  return Math.round(seconds * unit.perSecond * 10) / 10;
}
