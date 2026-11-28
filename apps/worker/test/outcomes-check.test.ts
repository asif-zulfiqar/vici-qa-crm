// outcomes:check (Task 03c Step A): signed delays, the nearest row, the summary buckets, the
// arguments, and that a phone number is never printed. Fixture data is masked.
import { describe, expect, it } from "vitest";
import { fromVicidialTime, parsePhoneNumberLog, VicidialError } from "@vici/shared";
import {
  bucketOf,
  checkCall,
  formatDelay,
  parseCheckArgs,
  runOutcomesCheck,
} from "../src/outcomes-check";
import type { UnmatchedCall } from "../src/rows";
import { fakeContext, type StoredCall } from "./fakes";
import { fixture } from "./helpers";

/** 13:00 Eastern on 19 Nov. */
const NOW = new Date("2026-11-19T18:00:00Z");
const WINDOW = { beforeSec: 0, afterSec: 60 };
const MIN_AGE_MS = 2 * 60_000;
// Fixture rows of phone 5550100001: 20 Nov 15:06:24 (1006, DAIR), 20 Nov 13:11:51 (1006, A),
// 19 Nov 10:27:44 (1004, N), 18 Nov 13:03:28 (1004, CALLBK), 17 Nov 09:15:02 (1007, N).
const ROWS = parsePhoneNumberLog(fixture("phone_number_log.json"));

const unmatched = (recordingId: string, user: string, start: string, phone = "5550100001"): UnmatchedCall => ({
  recordingId,
  vicidialUser: user,
  phone,
  startedAt: fromVicidialTime(start),
  durationSec: 42,
  outcomeAttempts: 5,
});

const stored = (call: UnmatchedCall, change: Partial<StoredCall> = {}): StoredCall => ({
  ...call,
  phone: call.phone,
  leadId: "70001",
  recordingUrl: `https://203.0.113.10/RECORDINGS/MP3/x_${call.phone}-all.mp3`,
  campaignId: null,
  status: null,
  listId: null,
  callLengthSec: null,
  hangupReason: null,
  outcomeCheckedAt: null,
  ...change,
});

describe("checkCall", () => {
  it("a log row 6 s BEFORE the recording start: negative delay, outside today's window", () => {
    const line = checkCall(unmatched("9001", "1004", "2026-11-19 10:27:50"), { rows: ROWS }, WINDOW);
    expect(line).toMatchObject({
      rowCount: 5,
      failed: null,
      nearest: { delaySec: -6, sameAgent: true, status: "N" },
      nearestSameAgentDelaySec: -6,
      insideWindow: false,
    });
    // A window that allows 10 s before the start would match it.
    expect(checkCall(unmatched("9001", "1004", "2026-11-19 10:27:50"), { rows: ROWS }, { beforeSec: 10, afterSec: 60 }).insideWindow).toBe(true);
  });

  it("a row 8 s after the start is inside today's window", () => {
    const line = checkCall(unmatched("9003", "1004", "2026-11-19 10:27:36"), { rows: ROWS }, WINDOW);
    expect(line).toMatchObject({ nearest: { delaySec: 8, sameAgent: true }, insideWindow: true });
  });

  it("shows the nearest row whatever its agent, and the nearest row of the same agent apart", () => {
    const line = checkCall(unmatched("9002", "1006", "2026-11-19 10:27:40"), { rows: ROWS }, WINDOW);
    expect(line.nearest).toEqual({ delaySec: 4, sameAgent: false, status: "N" });
    // 1006's nearest row is the next day, 13:11:51 (26 h 44 min 11 s later).
    expect(line.nearestSameAgentDelaySec).toBe(96_251);
    expect(line.insideWindow).toBe(false);
  });

  it("counts only rows of the call's own phone", () => {
    const line = checkCall(unmatched("9004", "1004", "2026-11-19 10:27:36", "5550100002"), { rows: ROWS }, WINDOW);
    expect(line).toMatchObject({ rowCount: 0, nearest: null, nearestSameAgentDelaySec: null, insideWindow: false });
  });

  it("a failed lookup", () => {
    const line = checkCall(unmatched("9001", "1004", "2026-11-19 10:27:50"), { failed: "parse" }, WINDOW);
    expect(line).toMatchObject({ rowCount: null, failed: "parse", nearest: null, insideWindow: false });
  });
});

describe("delays", () => {
  it("puts every delay in exactly one bucket, edges included", () => {
    const cases: [number, string][] = [
      [-61, "< -60 s"],
      [-60, "-60..-11 s"],
      [-11, "-60..-11 s"],
      [-10, "-10..-1 s"],
      [-1, "-10..-1 s"],
      [0, "0..60 s"],
      [60, "0..60 s"],
      [61, "61..300 s"],
      [300, "61..300 s"],
      [301, "> 300 s"],
    ];
    for (const [delay, bucket] of cases) expect(bucketOf(delay), String(delay)).toBe(bucket);
  });

  it("formats signed seconds, hours and days", () => {
    expect(formatDelay(8)).toBe("+8 s");
    expect(formatDelay(-4)).toBe("-4 s");
    expect(formatDelay(0)).toBe("0 s");
    expect(formatDelay(96_251)).toBe("+26.7 h");
    expect(formatDelay(-3 * 86_400)).toBe("-3.0 d");
  });
});

describe("parseCheckArgs", () => {
  it("defaults to 100 and reads --limit", () => {
    expect(parseCheckArgs([])).toEqual({ limit: 100 });
    expect(parseCheckArgs(["--limit=30"])).toEqual({ limit: 30 });
    expect(parseCheckArgs(["--limit=200"])).toEqual({ limit: 200 });
  });

  it("refuses a bad limit and unknown arguments", () => {
    for (const bad of ["--limit=0", "--limit=201", "--limit=abc", "--limit=1.5", "--limit=", "--limit=-5"]) {
      expect(() => parseCheckArgs([bad]), bad).toThrow("--limit must be a whole number 1-200");
    }
    for (const unknown of ["--limt=30", "30", "--date=2026-11-24"]) {
      expect(() => parseCheckArgs([unknown]), unknown).toThrow(`unknown argument "${unknown}"`);
    }
  });
});

describe("runOutcomesCheck", () => {
  function setup(vici: NonNullable<Parameters<typeof fakeContext>[0]>["vici"] = {}) {
    const fake = fakeContext({ now: NOW, vici });
    const add = (call: UnmatchedCall, change: Partial<StoredCall> = {}) =>
      fake.tables.calls.set(call.recordingId, stored(call, change));
    add(unmatched("9001", "1004", "2026-11-19 10:27:50")); // given up (5 tries): still checked
    add(unmatched("9002", "1006", "2026-11-19 10:27:40"), { outcomeAttempts: 0 });
    add(unmatched("9003", "1004", "2026-11-19 10:27:36"));
    add(unmatched("9004", "1004", "2026-11-19 10:00:00", "5550100002"));
    add(unmatched("9005", "1004", "2026-11-19 12:59:00")); // 1 minute old: too young
    add(unmatched("9006", "1004", "2026-11-19 10:20:00"), { status: "NI" }); // has a status
    add(unmatched("9007", "1004", "2026-11-19 10:10:00"), { phone: null }); // no phone
    return fake;
  }
  const run = (ctx: ReturnType<typeof setup>["ctx"], limit = 100) =>
    runOutcomesCheck(ctx, { limit, window: WINDOW, minAgeMs: MIN_AGE_MS });

  it("checks calls without a status, newest first, one lookup per phone, and prints the summary", async () => {
    const { ctx, calls, tables } = setup();
    const before = structuredClone([...tables.calls.values()]);
    const { text, ok } = await run(ctx);
    expect(ok).toBe(true);

    const lines = text.split("\n");
    expect(lines[0]).toMatch(/^recording\s+agent\s+started \(ET\)\s+rec len\s+nearest: delay\s+same agent\s+status\s+nearest same-agent\s+tries\s+rows for phone$/);
    expect(lines.slice(1, 5).map((l) => l.split(/\s{2,}/)[0])).toEqual(["9001", "9002", "9003", "9004"]);
    expect(lines[1]!.split(/\s{2,}/)).toEqual(["9001", "1004", "2026-11-19 10:27:50", "42 s", "-6 s", "yes", "N", "-6 s", "5", "5"]);
    expect(lines[4]!.split(/\s{2,}/)).toEqual(["9004", "1004", "2026-11-19 10:00:00", "42 s", "no rows", "-", "-", "-", "5", "0"]);

    expect(calls.filter((c) => c === "phone_number_log")).toHaveLength(2);
    expect(text).toContain("checked: 4 call(s) without a status, newest first, started before 2026-11-19 12:58:00 ET; 2 phone lookup(s), 0 call(s) with a failed lookup");
    expect(text).toContain("match window now: 0 s before .. 60 s after the recording start");
    expect(text).toContain(
      "nearest row (any agent):  < -60 s: 0 | -60..-11 s: 0 | -10..-1 s: 1 | 0..60 s: 2 | 61..300 s: 0 | > 300 s: 0 | no rows: 1 | lookup failed: 0",
    );
    expect(text).toContain(
      "nearest same-agent row:   < -60 s: 0 | -60..-11 s: 0 | -10..-1 s: 1 | 0..60 s: 1 | 61..300 s: 0 | > 300 s: 1 | no same-agent row: 1 | lookup failed: 0",
    );
    expect(text).toContain("same-agent row inside the window now: 1 ");
    expect(text).toContain("calls without a status and without a phone (can never be matched): 1");

    // Read only: nothing in the store changed, and no phone number is printed.
    expect([...tables.calls.values()]).toEqual(before);
    expect(tables.runs).toEqual([]);
    expect(text).not.toMatch(/555010000\d/);
  });

  it("honours --limit", async () => {
    const { ctx } = setup();
    const { text } = await run(ctx, 2);
    expect(text).toContain("checked: 2 call(s)");
  });

  it("keeps going after one failed lookup and shows its kind", async () => {
    const { ctx } = setup({
      phoneNumberLog: async (phone) => {
        if (phone === "5550100002") throw new VicidialError("phone_number_log", "parse", "unexpected answer");
        return ROWS;
      },
    });
    const { text, ok } = await run(ctx);
    expect(ok).toBe(true);
    expect(text).toMatch(/9004 .*lookup failed: parse/);
    expect(text).toContain("1 call(s) with a failed lookup");
    expect(text).not.toMatch(/555010000\d/);
  });

  it("stops when the dialer cannot be reached, and says how many calls were not checked", async () => {
    const { ctx } = setup({
      phoneNumberLog: async () => {
        throw new VicidialError("phone_number_log", "network", "request failed");
      },
    });
    const { text, ok } = await run(ctx);
    expect(ok).toBe(false);
    expect(text).toContain("STOPPED EARLY: the dialer cannot be reached (network: request failed); 4 call(s) not checked");
  });

  it("says so when there is nothing to check", async () => {
    const { ctx } = fakeContext({ now: NOW });
    const { text, ok } = await run(ctx);
    expect(ok).toBe(true);
    expect(text.split("\n")[0]).toBe("(no calls without a status)");
  });
});
