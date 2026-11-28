// outcomes:check (Task 03c Step A): measures why calls have no disposition. READ ONLY: it
// reads calls without a status, asks VICIdial for each phone's log (phone_number_log, one
// request per phone) and prints how far the nearest log row is from the recording start.
// It writes nothing: no call, no sync_runs row.
//
// Never prints a phone number or a lead name: a line holds the recording id, the agent, times,
// counts and a status code only.
import {
  matchCallLog,
  samePhone,
  toVicidialTime,
  VicidialError,
  type LogRowForMatch,
  type MatchWindow,
} from "@vici/shared";
import { describeError, dialerUnreachable, type JobContext } from "./jobs/context";
import type { UnmatchedCall } from "./rows";

export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 200;

/** Reads `--limit=N` (1-200, default 100). Any other argument is an error, so a typo is not ignored. */
export function parseCheckArgs(args: readonly string[]): { limit: number } {
  let limit = DEFAULT_LIMIT;
  const bad = new Error(`--limit must be a whole number 1-${MAX_LIMIT}`);
  for (const arg of args) {
    if (!arg.startsWith("--limit=")) throw new Error(`unknown argument "${arg}" (only --limit=N)`);
    const value = arg.slice("--limit=".length);
    if (!/^\d{1,4}$/.test(value)) throw bad;
    limit = Number(value);
    if (limit < 1 || limit > MAX_LIMIT) throw bad;
  }
  return { limit };
}

/** The log of one phone, or why it could not be read. */
export type PhoneLog = { rows: readonly LogRowForMatch[] } | { failed: string };

export type CheckLine = {
  recordingId: string;
  agent: string;
  startedAt: Date;
  recLenSec: number | null;
  tries: number;
  /** null when the lookup failed. */
  rowCount: number | null;
  failed: string | null;
  /** Nearest row by absolute time, whatever its agent. */
  nearest: { delaySec: number; sameAgent: boolean; status: string | null } | null;
  nearestSameAgentDelaySec: number | null;
  /** The sync's own rule (matchCallLog with the current window) finds a row. */
  insideWindow: boolean;
};

const delayOf = (row: LogRowForMatch, start: Date) => (row.callDate.getTime() - start.getTime()) / 1000;

function nearestRow(rows: readonly LogRowForMatch[], start: Date) {
  let best: { row: LogRowForMatch; delay: number } | null = null;
  for (const row of rows) {
    const delay = delayOf(row, start);
    // Closest by absolute time; on a tie the later row, like matchCallLog.
    if (!best || Math.abs(delay) < Math.abs(best.delay) || (Math.abs(delay) === Math.abs(best.delay) && delay > best.delay))
      best = { row, delay };
  }
  return best;
}

export function checkCall(call: UnmatchedCall, log: PhoneLog, window: MatchWindow): CheckLine {
  const base = {
    recordingId: call.recordingId,
    agent: call.vicidialUser,
    startedAt: call.startedAt,
    recLenSec: call.durationSec,
    tries: call.outcomeAttempts,
  };
  if ("failed" in log) {
    return { ...base, rowCount: null, failed: log.failed, nearest: null, nearestSameAgentDelaySec: null, insideWindow: false };
  }
  // Only rows of this phone (VICIdial may write it with a leading 1).
  const rows = log.rows.filter((row) => samePhone(row.phoneNumber, call.phone));
  const nearest = nearestRow(rows, call.startedAt);
  const nearestSameAgent = nearestRow(
    rows.filter((row) => row.user === call.vicidialUser),
    call.startedAt,
  );
  const match = matchCallLog({ user: call.vicidialUser, startedAt: call.startedAt, phone: call.phone }, rows, window);
  return {
    ...base,
    rowCount: rows.length,
    failed: null,
    nearest: nearest
      ? { delaySec: nearest.delay, sameAgent: nearest.row.user === call.vicidialUser, status: nearest.row.callStatus }
      : null,
    nearestSameAgentDelaySec: nearestSameAgent ? nearestSameAgent.delay : null,
    insideWindow: match !== null,
  };
}

/** Delay buckets of the summary (seconds, log row time minus recording start). */
export const BUCKETS: readonly { label: string; holds: (delaySec: number) => boolean }[] = [
  { label: "< -60 s", holds: (d) => d < -60 },
  { label: "-60..-11 s", holds: (d) => d >= -60 && d < -10 },
  { label: "-10..-1 s", holds: (d) => d >= -10 && d < 0 },
  { label: "0..60 s", holds: (d) => d >= 0 && d <= 60 },
  { label: "61..300 s", holds: (d) => d > 60 && d <= 300 },
  { label: "> 300 s", holds: (d) => d > 300 },
];

export const bucketOf = (delaySec: number) => BUCKETS.find((b) => b.holds(delaySec))!.label;

/** "+8 s", "-4 s", "0 s"; hours or days when far away. */
export function formatDelay(delaySec: number): string {
  const sign = delaySec > 0 ? "+" : delaySec < 0 ? "-" : "";
  const abs = Math.abs(delaySec);
  if (abs < 3600) return `${sign}${Math.round(abs)} s`;
  if (abs < 48 * 3600) return `${sign}${(abs / 3600).toFixed(1)} h`;
  return `${sign}${(abs / 86_400).toFixed(1)} d`;
}

const HEADERS = [
  "recording",
  "agent",
  "started (ET)",
  "rec len",
  "nearest: delay",
  "same agent",
  "status",
  "nearest same-agent",
  "tries",
  "rows for phone",
] as const;

function cells(line: CheckLine): string[] {
  const start = [line.recordingId, line.agent, toVicidialTime(line.startedAt), line.recLenSec === null ? "-" : `${line.recLenSec} s`];
  if (line.failed !== null) return [...start, `lookup failed: ${line.failed}`, "-", "-", "-", String(line.tries), "-"];
  return [
    ...start,
    line.nearest ? formatDelay(line.nearest.delaySec) : "no rows",
    line.nearest ? (line.nearest.sameAgent ? "yes" : "no") : "-",
    line.nearest?.status ?? "-",
    line.nearestSameAgentDelaySec === null ? "-" : formatDelay(line.nearestSameAgentDelaySec),
    String(line.tries),
    String(line.rowCount),
  ];
}

function table(rows: string[][]): string {
  const widths = HEADERS.map((header, i) => Math.max(header.length, ...rows.map((row) => row[i]!.length)));
  return [[...HEADERS], ...rows].map((row) => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd()).join("\n");
}

function countLine(title: string, delays: (number | null)[], noRowLabel: string, failed: number): string {
  const counts = BUCKETS.map((b) => `${b.label}: ${delays.filter((d) => d !== null && b.holds(d)).length}`);
  const none = delays.filter((d) => d === null).length;
  return `${title.padEnd(25)} ${[...counts, `${noRowLabel}: ${none}`, `lookup failed: ${failed}`].join(" | ")}`;
}

export type CheckReport = {
  lines: CheckLine[];
  withoutPhone: number;
  phonesLookedUp: number;
  startedBefore: Date;
  window: MatchWindow;
  /** Set when the run stopped early (dialer unreachable). */
  stopped: { reason: string; notChecked: number } | null;
};

export function formatReport(report: CheckReport): string {
  const { lines, window } = report;
  const ok = lines.filter((l) => l.failed === null);
  const failed = lines.length - ok.length;
  const out = [
    lines.length > 0 ? table(lines.map(cells)) : "(no calls without a status)",
    "",
    `checked: ${lines.length} call(s) without a status, newest first, started before ${toVicidialTime(report.startedBefore)} ET; ` +
      `${report.phonesLookedUp} phone lookup(s), ${failed} call(s) with a failed lookup`,
    `match window now: ${window.beforeSec} s before .. ${window.afterSec} s after the recording start (same agent, same phone)`,
    countLine("nearest row (any agent):", ok.map((l) => l.nearest?.delaySec ?? null), "no rows", failed),
    countLine("nearest same-agent row:", ok.map((l) => l.nearestSameAgentDelaySec), "no same-agent row", failed),
    `same-agent row inside the window now: ${ok.filter((l) => l.insideWindow).length} (the sync would match these; see their status: INCALL or empty means not final yet)`,
    `calls without a status and without a phone (can never be matched): ${report.withoutPhone}`,
  ];
  if (report.stopped)
    out.push(`STOPPED EARLY: ${report.stopped.reason}; ${report.stopped.notChecked} call(s) not checked`);
  return out.join("\n");
}

/** Runs the check. `progress` gets short lines without personal data. */
export async function runOutcomesCheck(
  ctx: JobContext,
  options: { limit: number; window: MatchWindow; minAgeMs: number; progress?: (line: string) => void },
): Promise<{ text: string; ok: boolean }> {
  // VICIdial writes the log row when the call ends: younger calls cannot have one yet.
  const startedBefore = new Date(ctx.now().getTime() - options.minAgeMs);
  const { calls, withoutPhone } = await ctx.store.unmatchedCalls({ startedBefore, limit: options.limit });
  const phones = new Set(calls.map((c) => c.phone)).size;
  options.progress?.(`checking ${calls.length} call(s), ${phones} phone(s): about ${phones} s at one request per second`);

  const logs = new Map<string, PhoneLog>();
  const lines: CheckLine[] = [];
  let stopped: CheckReport["stopped"] = null;
  for (const [index, call] of calls.entries()) {
    let log = logs.get(call.phone);
    if (log === undefined) {
      try {
        log = { rows: await ctx.vici.phoneNumberLog(call.phone) };
      } catch (error) {
        if (dialerUnreachable(error)) {
          stopped = { reason: `the dialer cannot be reached (${describeError(error)})`, notChecked: calls.length - index };
          break;
        }
        log = { failed: error instanceof VicidialError ? error.kind : "error" };
      }
      logs.set(call.phone, log);
    }
    lines.push(checkCall(call, log, options.window));
  }

  const text = formatReport({ lines, withoutPhone, phonesLookedUp: logs.size, startedBefore, window: options.window, stopped });
  return { text, ok: stopped === null };
}
