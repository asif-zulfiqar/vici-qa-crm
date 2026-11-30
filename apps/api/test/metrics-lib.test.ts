// Pure rules of Task 05: snapshot spans and bands, metrics values, hour values, contacts,
// sync health checks, callback states, CSV cells.
import { describe, expect, it } from "vitest";
import { DEFAULT_OUTCOME_CATEGORIES, NON_CONTACT_CATEGORY_KEYS } from "@vici/db";
import { callbackState } from "../src/lib/callbacks";
import { checkCsvSize, csvCell, csvFileName, csvLine, MAX_CSV_ROWS, timeCells } from "../src/lib/csv";
import { bannerReasons, dispoCheckDay, dispoRowOk, snapshotGaps } from "../src/lib/health-checks";
import { agentValues, averageTimes, hourValues, resultValues, ZERO_TIMES } from "../src/lib/metrics";
import { bandsOf, spansOf, type Reading } from "../src/lib/spans";

const at = (time: string) => new Date(`2026-11-25T${time}Z`);
const reading = (time: string, status = "PAUSED", pauseCode: string | null = "BREAK", user = "1004"): Reading => ({
  vicidialUser: user,
  takenAt: at(time),
  status,
  pauseCode,
  campaignId: "MAIN",
});

describe("spans", () => {
  it("a reading counts until the agent's next reading, if within 2 minutes; the last counts nothing", () => {
    const spans = spansOf([reading("15:00:00"), reading("15:00:30"), reading("15:02:30"), reading("15:05:00")]);
    expect(spans.map((s) => [s.takenAt.toISOString().slice(11, 19), s.seconds])).toEqual([
      ["15:00:00", 30],
      ["15:00:30", 120],
      // 15:02:30 -> 15:05:00 is 150 s: a gap, not counted. 15:05:00 is the last reading.
    ]);
  });

  it("keeps agents apart, accepts any order, and treats an empty pause code as none", () => {
    const spans = spansOf([
      reading("15:00:30", "READY", "", "1001"),
      reading("15:00:00", "READY", "", "1004"),
      reading("15:00:00", "READY", "", "1001"),
      reading("15:01:00", "READY", null, "1004"),
    ]);
    expect(spans.map((s) => [s.vicidialUser, s.seconds, s.pauseCode])).toEqual([
      ["1001", 30, null],
      ["1004", 60, null],
    ]);
  });

  it("bands join back-to-back spans of the same state; a gap or a change starts a new band", () => {
    const bands = bandsOf(
      spansOf([
        reading("15:00:00", "PAUSED", "LOGIN"),
        reading("15:00:30", "PAUSED", "LOGIN"),
        reading("15:01:00", "READY", null),
        reading("15:01:30", "INCALL", null),
        reading("15:02:00", "INCALL", null),
        reading("15:02:30", "INCALL", null),
        reading("15:06:00", "INCALL", null), // after a gap
        reading("15:06:30", "PAUSED", "BREAK"),
      ]),
    );
    expect(bands.map((b) => [b.status, b.pauseCode, b.start.toISOString().slice(11, 19), b.end.toISOString().slice(11, 19), b.seconds])).toEqual([
      ["PAUSED", "LOGIN", "15:00:00", "15:01:00", 60],
      ["READY", null, "15:01:00", "15:01:30", 30],
      ["INCALL", null, "15:01:30", "15:02:30", 60],
      ["INCALL", null, "15:06:00", "15:06:30", 30],
    ]);
  });
});

describe("metrics values", () => {
  it("talk per call and shares of the logged-in time; null when there is nothing to divide by", () => {
    const times = { ...ZERO_TIMES, calls: 4, loggedInSec: 1000, talkSec: 200, pauseSec: 500, waitSec: 100 };
    expect(agentValues(times, 3)).toMatchObject({
      numbersDialed: 3,
      talkPerCallSec: 50,
      talkShare: 0.2,
      pauseShare: 0.5,
      waitShare: 0.1,
    });
    expect(agentValues(ZERO_TIMES, 0)).toMatchObject({ talkPerCallSec: null, talkShare: null, pauseShare: null, waitShare: null });
  });

  it("average of a bucket = total / agents", () => {
    expect(averageTimes({ ...ZERO_TIMES, calls: 9, talkSec: 30 }, 3)).toMatchObject({ calls: 3, talkSec: 10 });
    expect(averageTimes({ ...ZERO_TIMES, calls: 9 }, 0)).toEqual(ZERO_TIMES);
  });

  it("hour values = this hour's totals minus the previous stored hour; a missed hour merges into the next", () => {
    const hour = (h: number, calls: number, talkSec: number, user = "1004", statDate = "2026-11-25") => ({
      ...ZERO_TIMES,
      vicidialUser: user,
      statDate,
      hour: h,
      calls,
      talkSec,
    });
    const values = hourValues([
      hour(11, 9, 300),
      hour(9, 2, 100),
      hour(10, 5, 160), // 11 comes after 10
      hour(13, 12, 400), // 12 was missed: 13 holds both
      hour(9, 1, 10, "1001"),
      hour(9, 4, 50, "1004", "2026-11-26"), // a new day starts from 0
      hour(14, 11, 380), // VICIdial recounted lower: 0, not negative
    ]);
    expect(values.map((v) => [v.vicidialUser, v.statDate, v.hour, v.calls, v.talkSec])).toEqual([
      ["1001", "2026-11-25", 9, 1, 10],
      ["1004", "2026-11-25", 9, 2, 100],
      ["1004", "2026-11-25", 10, 3, 60],
      ["1004", "2026-11-25", 11, 4, 140],
      ["1004", "2026-11-25", 13, 3, 100],
      ["1004", "2026-11-25", 14, 0, 0],
      ["1004", "2026-11-26", 9, 4, 50],
    ]);
  });

  it("contacts leave out no answer, voicemail, ringing and dead calls, and calls without a category", () => {
    const rule = { nonContactKeys: new Set(NON_CONTACT_CATEGORY_KEYS) };
    const cat = (key: string) => DEFAULT_OUTCOME_CATEGORIES.find((c) => c.key === key)!;
    expect(
      resultValues([cat("appointment_set"), cat("appointment_set"), cat("callback"), cat("no_answer"), cat("voicemail"), null], rule),
    ).toEqual({ calls: 6, successes: 2, contacts: 3, conversion: 2 / 3 });
    expect(resultValues([cat("no_answer"), null], rule)).toEqual({ calls: 2, successes: 0, contacts: 0, conversion: null });
  });
});

describe("sync health checks", () => {
  it("a status is off only when it differs by more than 3 calls and more than 5%", () => {
    expect(dispoRowOk(10, 13)).toBe(true); // 3 calls
    expect(dispoRowOk(10, 14)).toBe(false);
    expect(dispoRowOk(200, 210)).toBe(true); // 5%
    expect(dispoRowOk(200, 211)).toBe(false);
    expect(dispoRowOk(0, 3)).toBe(true);
  });

  it("dispoCheckDay compares every status of both sides", () => {
    const day = dispoCheckDay(
      "2026-11-25",
      new Map([
        ["N", 14],
        ["INCALL", 3],
        ["A", 20],
      ]),
      new Map([
        ["N", 14],
        ["A", 10],
        ["XFER", 1],
      ]),
      new Map([["N", "No Answer"]]),
    );
    expect(day).toEqual({
      day: "2026-11-25",
      available: true,
      ok: false,
      rows: [
        { status: "A", statusName: null, vicidial: 20, ours: 10, difference: -10, ok: false },
        { status: "INCALL", statusName: null, vicidial: 3, ours: 0, difference: -3, ok: true },
        { status: "N", statusName: "No Answer", vicidial: 14, ours: 14, difference: 0, ok: true },
        { status: "XFER", statusName: null, vicidial: 0, ours: 1, difference: 1, ok: true },
      ],
    });
    expect(dispoCheckDay("2026-11-26", null, new Map(), new Map())).toEqual({ day: "2026-11-26", available: false, ok: true, rows: [] });
  });

  it("snapshot gaps: before the first run, between runs and up to now, over 2 minutes", () => {
    const gaps = snapshotGaps([at("05:01:00"), at("05:01:30"), at("05:10:00"), at("05:10:30")], at("05:00:00"), at("05:11:00"));
    expect(gaps).toEqual([{ start: "2026-11-25T05:01:30.000Z", end: "2026-11-25T05:10:00.000Z", seconds: 510 }]);
    expect(snapshotGaps([], at("05:00:00"), at("05:30:00"))).toEqual([
      { start: "2026-11-25T05:00:00.000Z", end: "2026-11-25T05:30:00.000Z", seconds: 1800 },
    ]);
    expect(snapshotGaps([at("05:30:00")], at("05:00:00"), at("05:40:00"))).toHaveLength(2);
  });

  it("banner reasons", () => {
    const ok = { day: "2026-11-25", available: true, ok: true, rows: [] };
    expect(bannerReasons({ lateJobs: [], lastLiveFloorFailed: false, dispoCheck: [ok] })).toEqual([]);
    expect(
      bannerReasons({
        lateJobs: ["calls"],
        lastLiveFloorFailed: true,
        dispoCheck: [{ ...ok, ok: false }, { ...ok, day: "2026-11-24", available: false, ok: false }],
      }),
    ).toEqual(["job calls is late", "the last live floor sync failed", "VICIdial's disposition counts for 2026-11-25 differ from ours"]);
  });
});

describe("callback states", () => {
  const now = at("15:00:00");
  const endOfToday = new Date("2026-11-26T05:00:00Z");
  const cb = (time: Date, status: string | null = "ACTIVE") => ({ callbackAt: time, status });

  it("upcoming after today, due today until its time, then missed while the lead is still CALLBK", () => {
    expect(callbackState(cb(new Date("2026-11-27T15:00:00Z")), "CALLBK", now, endOfToday)).toBe("upcoming");
    expect(callbackState(cb(at("18:00:00")), "CALLBK", now, endOfToday)).toBe("due_today");
    expect(callbackState(cb(at("15:00:00")), "CALLBK", now, endOfToday)).toBe("due_today");
    expect(callbackState(cb(at("14:59:59")), "CALLBK", now, endOfToday)).toBe("missed");
    expect(callbackState(cb(new Date("2026-11-20T15:00:00Z")), null, now, endOfToday)).toBe("missed"); // status unknown
  });

  it("closed: VICIdial marked it INACTIVE, or the lead is no longer CALLBK", () => {
    expect(callbackState(cb(at("18:00:00"), "INACTIVE"), "CALLBK", now, endOfToday)).toBeNull();
    expect(callbackState(cb(at("14:00:00")), "XFER", now, endOfToday)).toBeNull();
  });
});

describe("csv", () => {
  it("escapes quotes, commas and line breaks, and guards formulas", () => {
    expect(csvLine(["a", 'say "hi"', "x,y", "two\nlines", null, 12, -4, true])).toBe('a,"say ""hi""","x,y","two\nlines",,12,-4,yes');
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("+123")).toBe("'+123");
    expect(csvCell("-5 s")).toBe("'-5 s");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell(" padded ")).toBe('" padded "');
    expect(csvCell(Number.NaN)).toBe("");
  });

  it("time cells in Eastern and Pakistan time; file names; the row limit", () => {
    expect(timeCells("2026-11-25T15:30:00.000Z")).toEqual(["2026-11-25 10:30:00", "2026-11-25 20:30:00"]);
    expect(timeCells(null)).toEqual([null, null]);
    expect(csvFileName("agents", "2026-11-20", "2026-11-26")).toBe("agents-2026-11-20_2026-11-26.csv");
    expect(csvFileName("calls", "2026-11-25", "2026-11-25")).toBe("calls-2026-11-25.csv");
    expect(csvFileName("sync runs")).toBe("sync_runs.csv");
    expect(() => checkCsvSize(MAX_CSV_ROWS)).not.toThrow();
    expect(() => checkCsvSize(MAX_CSV_ROWS + 1)).toThrow("more than 50000");
  });
});
