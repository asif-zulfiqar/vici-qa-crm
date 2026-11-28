import { describe, expect, it } from "vitest";
import type { OutcomeRef } from "@vici/shared";
import {
  callsOfOutcome,
  callsOfStatus,
  conversion,
  pauseByAgent,
  pauseCodeColumns,
  rankOutcomes,
  rankStatuses,
  resultsByAgent,
  secondsOf,
  withBucketTotals,
} from "../src/lib/pivot";

const appointment: OutcomeRef = { key: "appointment", name: "Appointment set", color: "#16a34a", isSuccess: true };
const noAnswer: OutcomeRef = { key: "no_answer", name: "No answer", color: null, isSuccess: false };

describe("withBucketTotals", () => {
  it("puts a total after each bucket's agents, buckets in time order", () => {
    const rows = [
      { vicidialUser: "1004", fullName: null, bucket: "2026-11-26", start: "2026-11-26T05:00:00Z", n: 1 },
      { vicidialUser: "1001", fullName: null, bucket: "2026-11-25", start: "2026-11-25T05:00:00Z", n: 2 },
    ];
    const totals = [
      { bucket: "2026-11-26", start: "2026-11-26T05:00:00Z", n: 1 },
      { bucket: "2026-11-25", start: "2026-11-25T05:00:00Z", n: 2 },
    ];
    expect(withBucketTotals(rows, totals).map((r) => `${r.bucket} ${r.kind} ${r.vicidialUser}`)).toEqual([
      "2026-11-25 agent 1001",
      "2026-11-25 total ",
      "2026-11-26 agent 1004",
      "2026-11-26 total ",
    ]);
  });

  it("keeps agent rows of a bucket that has no total", () => {
    const out = withBucketTotals([{ vicidialUser: "1", fullName: null, bucket: "x", start: "2026-11-25T05:00:00Z" }], []);
    expect(out.map((r) => r.kind)).toEqual(["agent"]);
  });
});

describe("pause codes", () => {
  it("names the null code and keeps the API's order", () => {
    expect(pauseCodeColumns(["BREAK", "LUNCH", null])).toEqual([
      { key: "BREAK", label: "BREAK" },
      { key: "LUNCH", label: "LUNCH" },
      { key: "__none__", label: "No code" },
    ]);
  });

  it("finds the seconds of a code, 0 when missing", () => {
    const byCode = [
      { code: "BREAK", seconds: 600 },
      { code: null, seconds: 30 },
    ];
    expect(secondsOf(byCode, "BREAK")).toBe(600);
    expect(secondsOf(byCode, "__none__")).toBe(30);
    expect(secondsOf(byCode, "LUNCH")).toBe(0);
  });

  it("sums pause per code per agent over every bucket", () => {
    const out = pauseByAgent([
      { vicidialUser: "1004", fullName: null, totalSec: 700, byCode: [{ code: "BREAK", seconds: 600 }, { code: null, seconds: 100 }] },
      { vicidialUser: "1004", fullName: null, totalSec: 300, byCode: [{ code: "BREAK", seconds: 300 }] },
      { vicidialUser: "1001", fullName: null, totalSec: 0, byCode: [] },
    ]);
    expect(out).toEqual([{ vicidialUser: "1004", fullName: null, totalSec: 1000, byCode: { BREAK: 900, __none__: 100 } }]);
  });
});

describe("statuses and outcomes", () => {
  it("ranks statuses by calls over every row", () => {
    const out = rankStatuses([
      [
        { status: "NI", statusName: "Not interested", calls: 3 },
        { status: "A", statusName: "Answering machine", calls: 5 },
      ],
      [
        { status: "NI", statusName: "Not interested", calls: 4 },
        { status: null, statusName: null, calls: 1 },
      ],
    ]);
    expect(out.map((s) => [s.key, s.label, s.calls])).toEqual([
      ["NI", "NI · Not interested", 7],
      ["A", "A · Answering machine", 5],
      ["__none__", "No status", 1],
    ]);
  });

  it("ranks outcomes by calls with Not mapped last", () => {
    const out = rankOutcomes([
      [
        { outcome: null, calls: 50 },
        { outcome: noAnswer, calls: 10 },
      ],
      [{ outcome: appointment, calls: 12 }],
    ]);
    expect(out.map((o) => [o.key, o.calls])).toEqual([
      ["appointment", 12],
      ["no_answer", 10],
      ["__unmapped__", 50],
    ]);
    expect(out[2]!.label).toBe("Not mapped");
  });

  it("finds the calls of one status or outcome in a row", () => {
    expect(callsOfStatus([{ status: "NI", statusName: null, calls: 3 }], "NI")).toBe(3);
    expect(callsOfStatus([], "NI")).toBe(0);
    expect(callsOfOutcome([{ outcome: null, calls: 2 }], "__unmapped__")).toBe(2);
    expect(callsOfOutcome([{ outcome: appointment, calls: 2 }], "no_answer")).toBe(0);
  });
});

describe("results", () => {
  it("conversion is successes over contacts, null without contacts", () => {
    expect(conversion(2, 8)).toBe(0.25);
    expect(conversion(0, 0)).toBeNull();
  });

  it("sums per agent and works out the conversion over the range", () => {
    const out = resultsByAgent([
      { vicidialUser: "1004", fullName: null, calls: 20, successes: 1, contacts: 4 },
      { vicidialUser: "1004", fullName: null, calls: 10, successes: 1, contacts: 4 },
      { vicidialUser: "1001", fullName: null, calls: 5, successes: 0, contacts: 0 },
    ]);
    expect(out).toEqual([
      { vicidialUser: "1001", fullName: null, calls: 5, successes: 0, contacts: 0, conversion: null },
      { vicidialUser: "1004", fullName: null, calls: 30, successes: 2, contacts: 8, conversion: 0.25 },
    ]);
  });
});
