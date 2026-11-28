// Turning the metrics routes' nested lists (seconds per pause code, calls per status or per
// outcome) into table rows and chart bars. Pure, tested.
import type { AgentRef, Bucket, OutcomeCount, OutcomeRef, PauseCodeSeconds, StatusCount } from "@vici/shared";

/** A row per agent per bucket, with "Total" rows after each bucket's agents. */
export type BucketRow<V> = AgentRef & Bucket & V & { kind: "agent" | "total" };

/** Agents of each bucket (in the API's order), then that bucket's total. Buckets in time order. */
export function withBucketTotals<V extends object>(
  rows: readonly (AgentRef & Bucket & V)[],
  totals: readonly (Bucket & V)[],
): BucketRow<V>[] {
  const starts = new Map<string, number>();
  for (const r of [...totals, ...rows]) if (!starts.has(r.bucket)) starts.set(r.bucket, Date.parse(r.start));
  const buckets = [...starts.keys()].sort((a, b) => starts.get(a)! - starts.get(b)!);
  const out: BucketRow<V>[] = [];
  for (const bucket of buckets) {
    for (const r of rows) if (r.bucket === bucket) out.push({ ...r, kind: "agent" });
    for (const t of totals) if (t.bucket === bucket) out.push({ ...t, kind: "total", vicidialUser: "", fullName: null });
  }
  return out;
}

/** One column of a pivot: a key that is safe as an id, and its header. */
export type PivotKey = { key: string; label: string };

const NO_CODE = "__none__";
const UNMAPPED = "__unmapped__";

// Pause codes ----------------------------------------------------------------

export const pauseCodeKey = (code: string | null) => code ?? NO_CODE;
export const pauseCodeLabel = (code: string | null) => code ?? "No code";

/** The pause code columns, in the API's order (sorted, "no code" last). */
export function pauseCodeColumns(codes: readonly (string | null)[]): PivotKey[] {
  return codes.map((c) => ({ key: pauseCodeKey(c), label: pauseCodeLabel(c) }));
}

/** Seconds of one pause code in a row; 0 when the code is not there. */
export function secondsOf(byCode: readonly PauseCodeSeconds[], key: string): number {
  return byCode.find((c) => pauseCodeKey(c.code) === key)?.seconds ?? 0;
}

/** Pause seconds per code per agent over every bucket (for the chart), by agent id. */
export function pauseByAgent(
  rows: readonly (AgentRef & { totalSec: number; byCode: readonly PauseCodeSeconds[] })[],
): (AgentRef & { totalSec: number; byCode: Record<string, number> })[] {
  const sums = new Map<string, AgentRef & { totalSec: number; byCode: Record<string, number> }>();
  for (const r of rows) {
    const s = sums.get(r.vicidialUser) ?? { vicidialUser: r.vicidialUser, fullName: r.fullName, totalSec: 0, byCode: {} };
    s.totalSec += r.totalSec;
    for (const c of r.byCode) s.byCode[pauseCodeKey(c.code)] = (s.byCode[pauseCodeKey(c.code)] ?? 0) + c.seconds;
    sums.set(r.vicidialUser, s);
  }
  return [...sums.values()]
    .filter((s) => s.totalSec > 0)
    .sort((a, b) => a.vicidialUser.localeCompare(b.vicidialUser, "en", { numeric: true }));
}

// Statuses and outcomes ----------------------------------------------------------

export const statusKey = (status: string | null) => status ?? NO_CODE;
export const outcomeKey = (outcome: OutcomeRef | null) => outcome?.key ?? UNMAPPED;

/** A status or outcome with its calls over the whole range, most calls first. */
export type RankedCount = PivotKey & { calls: number; outcome?: OutcomeRef | null };

/** Calls per status over every row (most first; ties by code). */
export function rankStatuses(lists: readonly (readonly StatusCount[])[]): RankedCount[] {
  const sums = new Map<string, RankedCount>();
  for (const list of lists) {
    for (const s of list) {
      const key = statusKey(s.status);
      const label = s.status ? (s.statusName && s.statusName !== s.status ? `${s.status} · ${s.statusName}` : s.status) : "No status";
      const item = sums.get(key) ?? { key, label, calls: 0 };
      item.calls += s.calls;
      sums.set(key, item);
    }
  }
  return [...sums.values()].sort((a, b) => b.calls - a.calls || a.key.localeCompare(b.key));
}

/** Calls per outcome category over every row (most first; "Not mapped" last). */
export function rankOutcomes(lists: readonly (readonly OutcomeCount[])[]): RankedCount[] {
  const sums = new Map<string, RankedCount>();
  for (const list of lists) {
    for (const o of list) {
      const key = outcomeKey(o.outcome);
      const item = sums.get(key) ?? { key, label: o.outcome?.name ?? "Not mapped", calls: 0, outcome: o.outcome };
      item.calls += o.calls;
      sums.set(key, item);
    }
  }
  const unmapped = (r: RankedCount) => (r.key === UNMAPPED ? 1 : 0);
  return [...sums.values()].sort((a, b) => unmapped(a) - unmapped(b) || b.calls - a.calls || a.label.localeCompare(b.label));
}

export const callsOfStatus = (list: readonly StatusCount[], key: string) =>
  list.find((s) => statusKey(s.status) === key)?.calls ?? 0;

export const callsOfOutcome = (list: readonly OutcomeCount[], key: string) =>
  list.find((o) => outcomeKey(o.outcome) === key)?.calls ?? 0;

// Results ---------------------------------------------------------------------------

/** successes / contacts, null without contacts (the same rule as the API). */
export function conversion(successes: number, contacts: number): number | null {
  return contacts > 0 ? successes / contacts : null;
}

/** Successes, contacts and conversion per agent over every bucket, by agent id. */
export function resultsByAgent(
  rows: readonly (AgentRef & { calls: number; successes: number; contacts: number })[],
): (AgentRef & { calls: number; successes: number; contacts: number; conversion: number | null })[] {
  const sums = new Map<string, AgentRef & { calls: number; successes: number; contacts: number }>();
  for (const r of rows) {
    const s = sums.get(r.vicidialUser) ?? { vicidialUser: r.vicidialUser, fullName: r.fullName, calls: 0, successes: 0, contacts: 0 };
    s.calls += r.calls;
    s.successes += r.successes;
    s.contacts += r.contacts;
    sums.set(r.vicidialUser, s);
  }
  return [...sums.values()]
    .sort((a, b) => a.vicidialUser.localeCompare(b.vicidialUser, "en", { numeric: true }))
    .map((s) => ({ ...s, conversion: conversion(s.successes, s.contacts) }));
}
