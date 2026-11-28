import { describe, expect, it } from "vitest";
import type { SyncHealthResponse, SyncJobHealth, SyncRun } from "@vici/shared";
import { bannerState, describeSyncProblems, formatAgo, formatInterval, runDurationSec, signed, syncProblems } from "../src/lib/sync";

describe("formatInterval", () => {
  it.each([
    [30_000, "30 s"],
    [5 * 60_000, "5 min"],
    [6 * 3_600_000, "6 h"],
    [86_400_000, "1 day"],
    [2 * 86_400_000, "2 days"],
  ])("%i ms -> %s", (ms, text) => {
    expect(formatInterval(ms)).toBe(text);
  });
});

describe("formatAgo", () => {
  const now = Date.parse("2026-11-25T15:00:00Z");
  it.each([
    ["2026-11-25T15:00:02Z", "just now"],
    ["2026-11-25T15:00:10Z", "just now"], // a PC clock a little behind
    ["2026-11-25T14:59:15Z", "45 s ago"],
    ["2026-11-25T14:48:00Z", "12 min ago"],
    ["2026-11-25T12:00:00Z", "3 h ago"],
    ["2026-11-24T14:00:00Z", "1 day ago"],
    ["2026-11-22T15:00:00Z", "3 days ago"],
  ])("%s -> %s", (iso, text) => {
    expect(formatAgo(iso, now)).toBe(text);
  });
});

describe("runDurationSec", () => {
  it("is null while running", () => {
    expect(runDurationSec({ startedAt: "2026-11-25T15:00:00Z", finishedAt: null })).toBeNull();
    expect(runDurationSec({ startedAt: "2026-11-25T15:00:00Z", finishedAt: "2026-11-25T15:00:04.600Z" })).toBe(5);
  });
});

const run = (status: SyncRun["status"]): SyncRun => ({
  id: 1,
  job: "calls",
  startedAt: "2026-11-25T15:00:00.000Z",
  finishedAt: "2026-11-25T15:00:05.000Z",
  status,
  rowsWritten: 3,
  error: status === "failed" ? "timeout" : null,
  notes: null,
});

const job = (name: SyncJobHealth["job"], lastRun: SyncRun | null, late: boolean): SyncJobHealth => ({
  job: name,
  intervalMs: 60_000,
  lastRun,
  lastSuccessAt: null,
  late,
});

const health = (jobs: SyncJobHealth[]): SyncHealthResponse => ({ asOf: "2026-11-25T15:01:00.000Z", jobs });

describe("syncProblems", () => {
  it("is empty when every job is fine", () => {
    expect(syncProblems(health([job("calls", run("success"), false)]))).toEqual([]);
  });

  it("finds failed and late jobs", () => {
    const problems = syncProblems(
      health([
        job("calls", run("failed"), false),
        job("live-floor", run("success"), true),
        job("campaigns", run("running"), false),
        job("agent-stats", null, true),
      ]),
    );
    expect(problems).toEqual([
      { job: "calls", failed: true, late: false },
      { job: "live-floor", failed: false, late: true },
      { job: "agent-stats", failed: false, late: true },
    ]);
    expect(describeSyncProblems(problems)).toBe("calls (failed), live-floor (late), agent-stats (late)");
  });

  it("a job can be failed and late at once", () => {
    const problems = syncProblems(health([job("calls", run("failed"), true)]));
    expect(describeSyncProblems(problems)).toBe("calls (failed, late)");
  });
});

describe("bannerState", () => {
  it("before Task 05 (no banner field): shows for a failed or late job", () => {
    expect(bannerState(health([job("calls", run("success"), false)]))).toEqual({ show: false, reasons: "" });
    expect(bannerState(health([job("calls", run("failed"), false)]))).toEqual({ show: true, reasons: "calls (failed)" });
  });

  it("follows the API's banner and its reasons when they are there", () => {
    const failed = health([job("calls", run("failed"), false)]);
    expect(bannerState({ ...failed, banner: false })).toEqual({ show: false, reasons: "" });
    expect(
      bannerState({ ...health([]), banner: true, bannerReasons: ["job calls is late", "disposition check differs"] }),
    ).toEqual({ show: true, reasons: "job calls is late; disposition check differs" });
  });

  it("falls back to the job problems, then a plain hint, when the API gives no reasons", () => {
    expect(bannerState({ ...health([job("calls", run("failed"), false)]), banner: true, bannerReasons: [] })).toEqual({
      show: true,
      reasons: "calls (failed)",
    });
    expect(bannerState({ ...health([]), banner: true })).toEqual({ show: true, reasons: "see the sync health page" });
  });
});

describe("signed", () => {
  it("puts a plus before positive numbers", () => {
    expect(signed(3)).toBe("+3");
    expect(signed(-2)).toBe("-2");
    expect(signed(0)).toBe("0");
  });
});
