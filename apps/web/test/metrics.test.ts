import { describe, expect, it } from "vitest";
import type { AgentMetricRow, AgentMetricTotal, AgentMetricValues } from "@vici/shared";
import {
  bucketDay,
  bucketHeader,
  formatBucket,
  formatShare,
  metricsRangeError,
  metricTableRows,
  inUnit,
  shortBucket,
  timeUnit,
  utilisationByAgent,
} from "../src/lib/metrics";

const values = (over: Partial<AgentMetricValues> = {}): AgentMetricValues => ({
  calls: 10,
  loggedInSec: 3600,
  talkSec: 1200,
  pauseSec: 1800,
  waitSec: 300,
  dispoSec: 200,
  deadSec: 100,
  numbersDialed: 9,
  talkPerCallSec: 120,
  talkShare: 1 / 3,
  pauseShare: 0.5,
  waitShare: 300 / 3600,
  ...over,
});

const row = (user: string, bucket: string, start: string, over: Partial<AgentMetricValues> = {}): AgentMetricRow => ({
  vicidialUser: user,
  fullName: user,
  bucket,
  start,
  ...values(over),
});

const total = (bucket: string, start: string, agents: number): AgentMetricTotal => ({ bucket, start, agents, ...values() });

describe("metricsRangeError", () => {
  it("allows 7 days per hour, not 8", () => {
    expect(metricsRangeError({ from: "2026-11-20", to: "2026-11-26", period: "hour" })).toBeNull();
    expect(metricsRangeError({ from: "2026-11-19", to: "2026-11-26", period: "hour" })).toMatch(/at most 7 days/);
  });

  it("uses the normal 93-day limit for the other periods", () => {
    expect(metricsRangeError({ from: "2026-09-01", to: "2026-11-26", period: "day" })).toBeNull();
    expect(metricsRangeError({ from: "2026-01-01", to: "2026-11-26", period: "month" })).toMatch(/93 days/);
  });
});

describe("formatBucket", () => {
  it.each([
    ["2026-11-25 14:00", "hour", "Wed, Nov 25 · 2 PM"],
    ["2026-11-25 00:00", "hour", "Wed, Nov 25 · 12 AM"],
    ["2026-11-25 12:00", "hour", "Wed, Nov 25 · 12 PM"],
    ["2026-11-25", "day", "Wed, Nov 25"],
    ["2026-11-23", "week", "Week of Mon, Nov 23"],
    ["2026-11", "month", "Nov 2026"],
  ] as const)("%s per %s -> %s", (bucket, period, text) => {
    expect(formatBucket(bucket, period)).toBe(text);
  });

  it("shows an unexpected label as it came", () => {
    expect(formatBucket("2026-11-25 25:00", "hour")).toBe("2026-11-25 25:00");
    expect(formatBucket("2026-13", "month")).toBe("2026-13");
    expect(formatBucket("week 48", "week")).toBe("week 48");
  });
});

describe("shortBucket", () => {
  it("keeps axis labels short", () => {
    expect(shortBucket("2026-11-25 14:00", "hour", false)).toBe("2 PM");
    expect(shortBucket("2026-11-25 14:00", "hour", true)).toBe("Nov 25 2 PM");
    expect(shortBucket("2026-11-05", "day", true)).toBe("Nov 5");
    expect(shortBucket("2026-11", "month", true)).toBe("Nov 2026");
  });
});

describe("bucketDay and bucketHeader", () => {
  it("gives the day for hour and day buckets only", () => {
    expect(bucketDay("2026-11-25 14:00", "hour")).toBe("2026-11-25");
    expect(bucketDay("2026-11-25", "day")).toBe("2026-11-25");
    expect(bucketDay("2026-11-23", "week")).toBeUndefined();
    expect(bucketDay("2026-11", "month")).toBeUndefined();
    expect(bucketDay("nonsense", "day")).toBeUndefined();
  });

  it("names the first column", () => {
    expect(bucketHeader("hour")).toBe("Hour (ET)");
    expect(bucketHeader("month")).toBe("Month");
  });
});

describe("formatShare and time units", () => {
  it("rounds shares to whole percents", () => {
    expect(formatShare(0.4249)).toBe("42%");
    expect(formatShare(1)).toBe("100%");
    expect(formatShare(null)).toBe("—");
  });

  it("uses minutes under 2 hours and hours from there", () => {
    expect(timeUnit(7199).unit).toBe("min");
    expect(timeUnit(7200).unit).toBe("h");
    expect(timeUnit(0).unit).toBe("min");
  });

  it("turns seconds into the unit with one decimal", () => {
    expect(inUnit(5400, timeUnit(7200))).toBe(1.5);
    expect(inUnit(810, timeUnit(0))).toBe(13.5);
    expect(inUnit(0, timeUnit(0))).toBe(0);
  });
});

describe("metricTableRows", () => {
  it("puts each bucket's agents first, then its total and team average, buckets in time order", () => {
    const rows = [
      row("1004", "2026-11-26", "2026-11-26T05:00:00.000Z"),
      row("1001", "2026-11-25", "2026-11-25T05:00:00.000Z"),
      row("1004", "2026-11-25", "2026-11-25T05:00:00.000Z"),
    ];
    const totals = [total("2026-11-25", "2026-11-25T05:00:00.000Z", 2), total("2026-11-26", "2026-11-26T05:00:00.000Z", 1)];
    const averages = [total("2026-11-26", "2026-11-26T05:00:00.000Z", 1), total("2026-11-25", "2026-11-25T05:00:00.000Z", 2)];
    const out = metricTableRows(rows, totals, averages);
    expect(out.map((r) => `${r.bucket} ${r.kind} ${r.vicidialUser}`)).toEqual([
      "2026-11-25 agent 1001",
      "2026-11-25 agent 1004",
      "2026-11-25 total ",
      "2026-11-25 average ",
      "2026-11-26 agent 1004",
      "2026-11-26 total ",
      "2026-11-26 average ",
    ]);
    expect(out[2]!.agents).toBe(2);
    expect(out[0]!.agents).toBeNull();
  });

  it("is empty for an empty answer", () => {
    expect(metricTableRows([], [], [])).toEqual([]);
  });
});

describe("utilisationByAgent", () => {
  it("sums every bucket and splits the logged-in time", () => {
    const out = utilisationByAgent([
      row("1004", "a", "2026-11-25T05:00:00.000Z", { loggedInSec: 1000, talkSec: 500, pauseSec: 300, waitSec: 100, dispoSec: 50, deadSec: 50 }),
      row("1004", "b", "2026-11-26T05:00:00.000Z", { loggedInSec: 1000, talkSec: 300, pauseSec: 500, waitSec: 100, dispoSec: 100, deadSec: 0 }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ vicidialUser: "1004", loggedInSec: 2000, talk: 0.4, pause: 0.4, wait: 0.1, other: 0.1 });
  });

  it("leaves out agents without logged-in time and sorts by id (numbers in order)", () => {
    const out = utilisationByAgent([
      row("1010", "a", "2026-11-25T05:00:00.000Z"),
      row("1003", "a", "2026-11-25T05:00:00.000Z", { loggedInSec: 0, talkSec: 0, pauseSec: 0, waitSec: 0, dispoSec: 0, deadSec: 0 }),
      row("999", "a", "2026-11-25T05:00:00.000Z"),
    ]);
    expect(out.map((a) => a.vicidialUser)).toEqual(["999", "1010"]);
  });
});
