// Task 05 routes over HTTP with one shared, masked data set. Every expected number is worked
// out in the comments, so a failure shows which rule broke.
//
// Day 2026-11-25 (EST = UTC-5). NOW = 15:30Z = 10:30 Eastern.
// Agents: 1001 and 1004 (team alpha), 1006 (team beta).
import { describe, expect, it } from "vitest";
import { emptyData, makeCall, type FakeData } from "./fake-store";
import { ids, NOW, testApp, tokenFor } from "./fakes";
import { serve } from "./http";

const z = (time: string, day = "2026-11-25") => new Date(`${day}T${time}Z`);
const agent = (vicidialUser: string, userGroup: string, fullName: string) => ({
  vicidialUser,
  fullName,
  userGroup,
  active: true,
  lastSeenAt: NOW,
});
const reading = (user: string, time: string, status: string, pauseCode: string | null = null, campaignId: string | null = "MAIN") => ({
  vicidialUser: user,
  takenAt: z(time),
  campaignId,
  status,
  pauseCode,
  callsToday: 1,
});
const stats = (user: string, statDate: string, calls: number, loggedInSec: number, talkSec: number, pauseSec: number, waitSec: number, dispoSec: number, deadSec: number) => ({
  vicidialUser: user,
  statDate,
  calls,
  loggedInSec,
  talkSec,
  pauseSec,
  waitSec,
  dispoSec,
  deadSec,
});
const category = (key: string, isSuccess = false) => ({ key, name: key, color: null, isSuccess });

function data(): FakeData {
  const d = emptyData();
  d.agents = [agent("1001", "alpha", "Agent One"), agent("1004", "alpha", "Agent Four"), agent("1006", "beta", "Agent Six")];
  d.dailyStats = [
    stats("1004", "2026-11-24", 2, 1000, 100, 500, 300, 60, 40),
    stats("1004", "2026-11-25", 4, 3600, 600, 1800, 900, 200, 100),
    stats("1006", "2026-11-25", 3, 2000, 300, 1000, 500, 150, 50),
  ];
  // Calls of 25 Nov, 09:00-09:40 Eastern.
  d.calls = [
    makeCall({ recordingId: "9101", vicidialUser: "1004", startedAt: z("14:00:00"), phone: "5550100001", leadId: "70001", status: "SALE", durationSec: 120 }),
    makeCall({ recordingId: "9102", vicidialUser: "1004", startedAt: z("14:10:00"), phone: "5550100001", leadId: "70001", status: "N", durationSec: 10 }),
    makeCall({ recordingId: "9103", vicidialUser: "1004", startedAt: z("14:20:00"), phone: "5550100002", leadId: "70002", status: "NI", campaignId: "OTHER", durationSec: 40 }),
    makeCall({ recordingId: "9104", vicidialUser: "1006", startedAt: z("14:30:00"), phone: "5550100003", leadId: "70003", status: "A", durationSec: 20 }),
    makeCall({ recordingId: "9105", vicidialUser: "1006", startedAt: z("14:40:00"), phone: "5550100004", leadId: "70004", status: null, durationSec: 30 }),
  ];
  d.mappings = [
    { status: "SALE", campaignId: "*", category: category("appointment_set", true) },
    { status: "N", campaignId: "*", category: category("no_answer") },
    { status: "NI", campaignId: "*", category: category("not_interested") },
    { status: "A", campaignId: "*", category: category("voicemail") },
  ];
  d.statusNames = new Map([
    ["SALE", "Sale Made"],
    ["N", "No Answer"],
  ]);
  // Live-floor readings. 1004: LOGIN 60 s, INCALL 30, DISPO 30, BREAK 60, a gap, READY 30, a
  // gap, then BREAK at 15:29:00 (30 s) and the newest run at 15:29:30 (last: counts nothing).
  // 1006: PAUSED without a code 30 s, DISPO 30 s, a gap, DISPO from 15:26:00 to 15:29:30 (210 s).
  d.snapshots = [
    reading("1004", "14:00:00", "PAUSED", "LOGIN"),
    reading("1004", "14:00:30", "PAUSED", "LOGIN"),
    reading("1004", "14:01:00", "INCALL"),
    reading("1004", "14:01:30", "DISPO"),
    reading("1004", "14:02:00", "PAUSED", "BREAK"),
    reading("1004", "14:02:30", "PAUSED", "BREAK"),
    reading("1004", "14:03:00", "PAUSED", "BREAK"),
    reading("1004", "14:10:00", "READY"),
    reading("1004", "14:10:30", "READY"),
    reading("1004", "15:29:00", "PAUSED", "BREAK"),
    reading("1004", "15:29:30", "PAUSED", "BREAK"),
    reading("1006", "14:30:00", "PAUSED", ""),
    reading("1006", "14:30:30", "DISPO"),
    reading("1006", "14:31:00", "DISPO"),
    ...["15:26:00", "15:26:30", "15:27:00", "15:27:30", "15:28:00", "15:28:30", "15:29:00", "15:29:30"].map((t) => reading("1006", t, "DISPO")),
  ];
  d.syncRuns = [
    { id: 1, job: "live-floor", startedAt: z("15:29:30"), finishedAt: z("15:29:31"), status: "success", rowsWritten: 2, error: null, notes: null },
    { id: 2, job: "live-floor", startedAt: z("15:29:00"), finishedAt: z("15:29:01"), status: "success", rowsWritten: 2, error: null, notes: null },
  ];
  // Cumulative day totals at the last reading of each hour (Eastern hours 9 and 10).
  d.hourStats = [
    { vicidialUser: "1004", statDate: "2026-11-25", hour: 9, calls: 3, loggedInSec: 2400, talkSec: 500, pauseSec: 1200, waitSec: 500, dispoSec: 150, deadSec: 50 },
    { vicidialUser: "1004", statDate: "2026-11-25", hour: 10, calls: 4, loggedInSec: 3600, talkSec: 600, pauseSec: 1800, waitSec: 900, dispoSec: 200, deadSec: 100 },
  ];
  d.leads = [
    {
      leadId: "70001",
      listId: "178",
      status: "CALLBK",
      phone: "5550100001",
      vendorLeadCode: "V-1",
      sourceId: "WEB",
      firstName: "Clinic A",
      lastName: null,
      address1: "100 Example St",
      address2: null,
      city: "Columbus",
      state: "OH",
      postalCode: "43068",
      email: "front@clinic.example.test",
      calledCount: 4,
      lastLocalCallTime: z("14:10:05"),
      entryDate: null,
    },
  ];
  d.leadCalls = [
    // The log rows of our calls 9101 (+8 s) and 9102 (+5 s), one of beta's agent and an older one.
    { phone: "5550100001", callDate: z("14:00:08"), vicidialUser: "1004", callStatus: "SALE", lengthSec: 110, hangupReason: "AGENT", listId: "178" },
    { phone: "5550100001", callDate: z("14:10:05"), vicidialUser: "1004", callStatus: "N", lengthSec: 8, hangupReason: "CALLER", listId: "178" },
    { phone: "15550100001", callDate: z("15:00:00", "2026-11-20"), vicidialUser: "1006", callStatus: "CALLBK", lengthSec: 30, hangupReason: "AGENT", listId: "178" },
    { phone: "5550100001", callDate: z("13:00:00", "2026-11-18"), vicidialUser: "1001", callStatus: "N", lengthSec: 0, hangupReason: "AGENT", listId: "178" },
  ];
  d.callbacks = [
    { leadId: "70001", callbackAt: z("18:00:00"), vicidialUser: "1004", status: "ACTIVE", comments: "Call after lunch" }, // due today
    { leadId: "70002", callbackAt: z("15:00:00", "2026-11-27"), vicidialUser: "1004", status: "ACTIVE", comments: null }, // upcoming
    { leadId: "70003", callbackAt: z("15:00:00", "2026-11-24"), vicidialUser: "1006", status: "ACTIVE", comments: null }, // missed
    { leadId: "70004", callbackAt: z("14:00:00"), vicidialUser: "1006", status: "ACTIVE", comments: null }, // lead is XFER now: closed
    { leadId: "70005", callbackAt: z("19:00:00"), vicidialUser: null, status: "ACTIVE", comments: null }, // anyone: every-team users only
    { leadId: "70006", callbackAt: z("15:00:00", "2026-10-01"), vicidialUser: "1004", status: "ACTIVE", comments: null }, // before 30 days
    { leadId: "70007", callbackAt: z("20:00:00"), vicidialUser: "1004", status: "INACTIVE", comments: null }, // done
  ];
  d.leadStates = new Map([
    ["70001", { status: "CALLBK", phone: "5550100001" }],
    ["70002", { status: "CALLBK", phone: "5550100002" }],
    ["70003", { status: "CALLBK", phone: "5550100003" }],
    ["70004", { status: "XFER", phone: "5550100004" }],
    ["70005", { status: "CALLBK", phone: "5550100005" }],
  ]);
  d.dispoCounts = [
    { statDate: "2026-11-25", campaignId: "MAIN", status: "SALE", count: 1 },
    { statDate: "2026-11-25", campaignId: "MAIN", status: "N", count: 1 },
    { statDate: "2026-11-25", campaignId: "MAIN", status: "A", count: 1 },
    { statDate: "2026-11-25", campaignId: "OTHER", status: "NI", count: 1 },
  ];
  return d;
}

/** The app with this data. `grant` adds permissions to a user (an admin override). */
async function setup(change: (d: FakeData) => void = () => undefined, grant: Record<string, string[]> = {}) {
  const d = data();
  change(d);
  const app = testApp({}, d);
  for (const [user, keys] of Object.entries(grant)) app.tables.overrides.set(user, new Map(keys.map((k) => [k, true])));
  const call = await serve(app.app);
  const get = async (path: string, user = ids.manager) => {
    const res = await call(`/api${path}`, { token: tokenFor(user) });
    const type = res.headers.get("content-type") ?? "";
    return { status: res.status, headers: res.headers, body: type.includes("json") ? await res.json() : await res.text() };
  };
  return { get, call, tables: app.tables };
}

const D = "from=2026-11-25";

describe("GET /api/metrics/agents", () => {
  it("per agent per day: times from the daily stats, numbers dialed from calls, shares", async () => {
    const { get } = await setup();
    const { status, body } = await get(`/metrics/agents?${D}`);
    expect(status).toBe(200);
    expect(body.rows).toEqual([
      {
        vicidialUser: "1004",
        fullName: "Agent Four",
        bucket: "2026-11-25",
        start: "2026-11-25T05:00:00.000Z",
        calls: 4,
        loggedInSec: 3600,
        talkSec: 600,
        pauseSec: 1800,
        waitSec: 900,
        dispoSec: 200,
        deadSec: 100,
        numbersDialed: 2, // 5550100001 twice, 5550100002
        talkPerCallSec: 150,
        talkShare: 600 / 3600,
        pauseShare: 0.5,
        waitShare: 0.25,
      },
      expect.objectContaining({ vicidialUser: "1006", calls: 3, loggedInSec: 2000, numbersDialed: 2 }),
    ]);
    // Totals: 4 + 3 calls; 4 distinct phones; average agent = total / 2.
    expect(body.totals).toEqual([expect.objectContaining({ bucket: "2026-11-25", agents: 2, calls: 7, loggedInSec: 5600, numbersDialed: 4 })]);
    expect(body.teamAverage).toEqual([expect.objectContaining({ agents: 2, calls: 3.5, loggedInSec: 2800, numbersDialed: 2 })]);
  });

  it("per hour from the cumulative hour rows; per week sums the days", async () => {
    const { get } = await setup();
    const hours = await get(`/metrics/agents?${D}&period=hour&agent=1004`);
    expect(hours.body.rows.map((r: { bucket: string; calls: number; talkSec: number }) => [r.bucket, r.calls, r.talkSec])).toEqual([
      ["2026-11-25 09:00", 3, 500],
      ["2026-11-25 10:00", 1, 100], // 4 - 3 calls, 600 - 500 talk
    ]);
    const week = await get(`/metrics/agents?from=2026-11-24&to=2026-11-25&period=week&agent=1004`);
    expect(week.body.rows).toEqual([expect.objectContaining({ bucket: "2026-11-23", calls: 6, loggedInSec: 4600 })]);
  });

  it("checks the query: hour needs at most 7 days, a known period", async () => {
    const { get } = await setup();
    const tooLong = await get(`/metrics/agents?from=2026-11-01&to=2026-11-08&period=hour`);
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.issues).toEqual([{ path: "query.period", message: "period=hour needs a range of at most 7 days" }]);
    expect((await get(`/metrics/agents?from=2026-11-02&to=2026-11-08&period=hour`)).status).toBe(200);
    expect((await get(`/metrics/agents?${D}&period=year`)).status).toBe(400);
  });

  it("scope: a team lead sees only alpha, an agent only themself; campaign keeps agents with calls in it", async () => {
    const { get } = await setup();
    const lead = await get(`/metrics/agents?${D}`, ids.lead);
    expect(lead.body.rows.map((r: { vicidialUser: string }) => r.vicidialUser)).toEqual(["1004"]);
    const own = await get(`/metrics/agents?from=2026-11-24&to=2026-11-25`, ids.agent);
    expect(own.body.rows.map((r: { vicidialUser: string; bucket: string }) => `${r.vicidialUser} ${r.bucket}`)).toEqual([
      "1004 2026-11-24",
      "1004 2026-11-25",
    ]);
    const other = await get(`/metrics/agents?${D}&campaign=OTHER`);
    expect(other.body.rows).toEqual([expect.objectContaining({ vicidialUser: "1004", numbersDialed: 1 })]);
  });

  it("CSV: needs reports.export, then a file with a header line", async () => {
    const without = await setup();
    expect((await without.get(`/metrics/agents?${D}&format=csv`)).status).toBe(403);
    expect((await without.get(`/metrics/agents?${D}&format=xml`)).status).toBe(400);

    const { get } = await setup(undefined, { [ids.manager]: ["reports.export"] });
    const res = await get(`/metrics/agents?${D}&format=csv`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="agent-metrics-2026-11-25.csv"');
    const lines = (res.body as string).replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe(
      "bucket,agent,name,calls,logged in (s),talk (s),pause (s),wait (s),dispo (s),dead (s),numbers dialed,talk per call (s),talk share,pause share,wait share",
    );
    expect(lines[1]).toBe("2026-11-25,1004,Agent Four,4,3600,600,1800,900,200,100,2,150,0.1667,0.5,0.25");
    expect(lines).toHaveLength(3);
  });
});

describe("GET /api/metrics/talk-scatter", () => {
  it("one point per agent over the range", async () => {
    const { get } = await setup();
    const { body } = await get(`/metrics/talk-scatter?from=2026-11-24&to=2026-11-25`);
    expect(body.points).toEqual([
      // 1004: 6 calls, 700 talk, 4600 logged in -> 116.7 s per call, 547.8 s per logged-in hour
      { vicidialUser: "1004", fullName: "Agent Four", calls: 6, talkSec: 700, loggedInSec: 4600, talkPerCallSec: 700 / 6, talkPerLoggedInHourSec: (700 / 4600) * 3600 },
      expect.objectContaining({ vicidialUser: "1006", calls: 3 }),
    ]);
  });

  it("needs agents.view (not only agents.view_own)", async () => {
    const { get } = await setup();
    expect((await get(`/metrics/talk-scatter?${D}`, ids.agent)).status).toBe(403);
  });
});

describe("GET /api/metrics/pauses", () => {
  it("seconds per pause code from the readings (2-minute rule), per agent and bucket", async () => {
    const { get } = await setup();
    const { body } = await get(`/metrics/pauses?${D}`);
    expect(body.codes).toEqual(["BREAK", "LOGIN", null]);
    expect(body.rows).toEqual([
      // BREAK: 14:02:00 + 14:02:30 (14:03:00 is followed by a gap) + 15:29:00 = 90; LOGIN 60.
      expect.objectContaining({ vicidialUser: "1004", totalSec: 150, byCode: [{ code: "BREAK", seconds: 90 }, { code: "LOGIN", seconds: 60 }] }),
      expect.objectContaining({ vicidialUser: "1006", totalSec: 30, byCode: [{ code: null, seconds: 30 }] }),
    ]);
    expect(body.totals).toEqual([expect.objectContaining({ totalSec: 180 })]);
  });

  it("per hour, and a campaign filter on the readings", async () => {
    const { get } = await setup();
    const hours = await get(`/metrics/pauses?${D}&period=hour&agent=1004`);
    expect(hours.body.rows.map((r: { bucket: string; totalSec: number }) => [r.bucket, r.totalSec])).toEqual([
      ["2026-11-25 09:00", 120],
      ["2026-11-25 10:00", 30],
    ]);
    expect((await get(`/metrics/pauses?${D}&campaign=OTHER`)).body.rows).toEqual([]);
  });
});

describe("GET /api/metrics/dispositions", () => {
  it("calls per status and per outcome, and time in DISPO from the readings", async () => {
    const { get } = await setup();
    const { body } = await get(`/metrics/dispositions?${D}`);
    expect(body.rows[0]).toEqual({
      vicidialUser: "1004",
      fullName: "Agent Four",
      bucket: "2026-11-25",
      start: "2026-11-25T05:00:00.000Z",
      calls: 3,
      byStatus: [
        { status: "N", statusName: "No Answer", calls: 1 },
        { status: "NI", statusName: null, calls: 1 },
        { status: "SALE", statusName: "Sale Made", calls: 1 },
      ],
      byOutcome: [
        { outcome: category("appointment_set", true), calls: 1 },
        { outcome: category("no_answer"), calls: 1 },
        { outcome: category("not_interested"), calls: 1 },
      ],
      dispoSec: 30,
    });
    // 1006: one A, one without status (and so without outcome); DISPO 30 + 210 s.
    expect(body.rows[1]).toMatchObject({
      vicidialUser: "1006",
      calls: 2,
      byStatus: [
        { status: "A", calls: 1 },
        { status: null, statusName: null, calls: 1 },
      ],
      byOutcome: [
        { outcome: category("voicemail"), calls: 1 },
        { outcome: null, calls: 1 },
      ],
      dispoSec: 240,
    });
    expect(body.totals[0]).toMatchObject({ calls: 5, dispoSec: 270 });
  });
});

describe("GET /api/metrics/timesheet", () => {
  it("first and last reading per day, logged-in time from the stats, totals", async () => {
    const { get } = await setup();
    const { body } = await get(`/metrics/timesheet?from=2026-11-24&to=2026-11-25`);
    expect(body.rows).toEqual([
      { vicidialUser: "1004", fullName: "Agent Four", day: "2026-11-24", firstSeenAt: null, lastSeenAt: null, loggedInSec: 1000 },
      { vicidialUser: "1004", fullName: "Agent Four", day: "2026-11-25", firstSeenAt: "2026-11-25T14:00:00.000Z", lastSeenAt: "2026-11-25T15:29:30.000Z", loggedInSec: 3600 },
      { vicidialUser: "1006", fullName: "Agent Six", day: "2026-11-25", firstSeenAt: "2026-11-25T14:30:00.000Z", lastSeenAt: "2026-11-25T15:29:30.000Z", loggedInSec: 2000 },
    ]);
    expect(body.totals).toEqual([
      { vicidialUser: "1004", fullName: "Agent Four", days: 2, loggedInSec: 4600 },
      { vicidialUser: "1006", fullName: "Agent Six", days: 1, loggedInSec: 2000 },
    ]);
    expect(body.grandTotal).toEqual({ agents: 2, days: 3, loggedInSec: 6600 });
  });

  it("hr.view alone is enough; the CSV has Eastern and Pakistan time columns", async () => {
    const { get } = await setup(undefined, { [ids.leadNoTeam]: ["hr.view", "data.all_teams", "reports.export"] });
    const res = await get(`/metrics/timesheet?${D}&format=csv`, ids.leadNoTeam);
    expect(res.status).toBe(200);
    const lines = (res.body as string).replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe("day,agent,name,first seen (ET),first seen (PKT),last seen (ET),last seen (PKT),logged in (s)");
    expect(lines[1]).toBe("2026-11-25,1004,Agent Four,2026-11-25 09:00:00,2026-11-25 19:00:00,2026-11-25 10:29:30,2026-11-25 20:29:30,3600");
  });
});

describe("GET /api/metrics/logged-in", () => {
  it("distinct agents with logged-in time per day or month; week is refused", async () => {
    const { get } = await setup();
    const days = await get(`/metrics/logged-in?from=2026-11-24&to=2026-11-25`);
    expect(days.body.buckets).toEqual([
      { bucket: "2026-11-24", start: "2026-11-24T05:00:00.000Z", agents: 1, vicidialUsers: ["1004"] },
      { bucket: "2026-11-25", start: "2026-11-25T05:00:00.000Z", agents: 2, vicidialUsers: ["1004", "1006"] },
    ]);
    const month = await get(`/metrics/logged-in?from=2026-11-24&to=2026-11-25&period=month`);
    expect(month.body.buckets).toEqual([{ bucket: "2026-11", start: "2026-11-01T04:00:00.000Z", agents: 2, vicidialUsers: ["1004", "1006"] }]);
    expect((await get(`/metrics/logged-in?${D}&period=week`)).status).toBe(400);
  });
});

describe("GET /api/metrics/results", () => {
  it("successes, contacts and conversion from the outcome categories; needs transfers.view", async () => {
    const plain = await setup();
    expect((await plain.get(`/metrics/results?${D}`)).status).toBe(403);
    const { get } = await setup(undefined, { [ids.manager]: ["transfers.view"] });
    const { body } = await get(`/metrics/results?${D}`);
    expect(body.rows).toEqual([
      // appointment_set (success, contact), no_answer, not_interested (contact)
      expect.objectContaining({ vicidialUser: "1004", calls: 3, successes: 1, contacts: 2, conversion: 0.5 }),
      // voicemail and a call without a category: no contact
      expect.objectContaining({ vicidialUser: "1006", calls: 2, successes: 0, contacts: 0, conversion: null }),
    ]);
    expect(body.totals).toEqual([expect.objectContaining({ calls: 5, successes: 1, contacts: 2, conversion: 0.5 })]);
  });
});

describe("one agent", () => {
  it("timeline: bands of the day and one mark per call", async () => {
    const { get } = await setup();
    const { status, body } = await get(`/agents/1004/timeline?day=2026-11-25`);
    expect(status).toBe(200);
    expect(body.bands.map((b: { status: string; pauseCode: string | null; start: string; seconds: number }) => [b.status, b.pauseCode, b.start.slice(11, 19), b.seconds])).toEqual([
      ["PAUSED", "LOGIN", "14:00:00", 60],
      ["INCALL", null, "14:01:00", 30],
      ["DISPO", null, "14:01:30", 30],
      ["PAUSED", "BREAK", "14:02:00", 60],
      ["READY", null, "14:10:00", 30],
      ["PAUSED", "BREAK", "15:29:00", 30],
    ]);
    expect(body.calls.map((c: { recordingId: string; outcome: { key: string } | null }) => [c.recordingId, c.outcome?.key ?? null])).toEqual([
      ["9101", "appointment_set"],
      ["9102", "no_answer"],
      ["9103", "not_interested"],
    ]);
  });

  it("timeline: 404 outside the scope or unknown, 400 for a bad user", async () => {
    const { get } = await setup();
    expect((await get(`/agents/1006/timeline?day=2026-11-25`, ids.lead)).status).toBe(404);
    expect((await get(`/agents/1006/timeline?day=2026-11-25`, ids.agent)).status).toBe(404); // own only
    expect((await get(`/agents/1004/timeline`, ids.agent)).status).toBe(200); // today by default
    expect((await get(`/agents/9999/timeline?day=2026-11-25`)).status).toBe(404);
    expect((await get(`/agents/a%20b/timeline`)).status).toBe(400);
  });

  it("live view: status now, today's bands and totals; null when not logged in", async () => {
    const { get } = await setup();
    const { body } = await get(`/live-floor/agents/1006`);
    expect(body).toMatchObject({
      vicidialUser: "1006",
      fullName: "Agent Six",
      asOf: "2026-11-25T15:29:30.000Z",
      stale: false,
      agent: { vicidialUser: "1006", status: "DISPO", secondsInStatus: 210, statusStartKnown: false },
      today: { calls: 3, loggedInSec: 2000, talkSec: 300, pauseSec: 1000, waitSec: 500, dispoSec: 150, deadSec: 50 },
    });
    expect(body.bands.at(-1)).toMatchObject({ status: "DISPO", seconds: 210 });
    const away = await get(`/live-floor/agents/1001`);
    expect(away.body).toMatchObject({ agent: null, bands: [], today: null });
    expect((await get(`/live-floor/agents/1006`, ids.lead)).status).toBe(404);
  });
});

describe("lead history", () => {
  it("every team, with personal data: the log of the phone (also with a leading 1), linked to our recordings", async () => {
    const { get } = await setup();
    const { status, body } = await get(`/leads/70001`);
    expect(status).toBe(200);
    expect(body.lead).toMatchObject({ leadId: "70001", piiMasked: false, phone: "5550100001", firstName: "Clinic A", email: "front@clinic.example.test", city: "Columbus", statusName: null });
    expect(body.calls.map((c: { callDate: string; vicidialUser: string; status: string; recordingId: string | null }) => [c.callDate.slice(0, 10), c.vicidialUser, c.status, c.recordingId])).toEqual([
      ["2026-11-25", "1004", "N", "9102"],
      ["2026-11-25", "1004", "SALE", "9101"],
      ["2026-11-20", "1006", "CALLBK", null],
      ["2026-11-18", "1001", "N", null],
    ]);
    expect(body.calls[1].outcome).toEqual(category("appointment_set", true));
    expect(body).toMatchObject({
      timesDialed: 4,
      firstStatus: "N",
      latestStatus: "N",
      totalTalkSec: 148,
      latestCallTalkSec: 8,
      callback: { callbackAt: "2026-11-25T18:00:00.000Z", vicidialUser: "1004", status: "ACTIVE", comments: "Call after lunch" },
    });
  });

  it("a team lead without calls.view_pii: only team alpha's calls, personal fields hidden", async () => {
    const { get } = await setup();
    const { body } = await get(`/leads/70001`, ids.lead);
    expect(body.lead).toMatchObject({
      leadId: null,
      piiMasked: true,
      phone: "•••-•••-0001",
      firstName: null,
      address1: null,
      email: null,
      postalCode: null,
      vendorLeadCode: null,
      city: "Columbus",
      state: "OH",
    });
    expect(body.calls.map((c: { vicidialUser: string }) => c.vicidialUser)).toEqual(["1004", "1004", "1001"]);
    expect(body.callback.comments).toBeNull();
    expect(JSON.stringify(body)).not.toContain("5550100001");
  });

  it("404 for a lead without a call in the scope; 400 for a bad id", async () => {
    const { get } = await setup();
    expect((await get(`/leads/70003`, ids.lead)).status).toBe(404); // a beta call
    expect((await get(`/leads/99999`)).status).toBe(404);
    expect((await get(`/leads/70003`)).status).toBe(200); // every team: lead not stored yet, but a call
    expect((await get(`/leads/abc`)).status).toBe(400);
  });

  it("from a call: the same history for users who never see a lead id", async () => {
    const { get } = await setup();
    const res = await get(`/calls/9101/lead`, ids.lead);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ timesDialed: 3, lead: { piiMasked: true, leadId: null } });
    expect((await get(`/calls/9104/lead`, ids.lead)).status).toBe(404); // a beta call
  });
});

describe("GET /api/alerts/live", () => {
  it("agents over a limit, longest over first, with the limits", async () => {
    const { get } = await setup();
    const { body } = await get(`/alerts/live`);
    // 1006 is in DISPO for 210 s > 2 min; 1004 is paused 30 s < 15 min.
    expect(body).toEqual({
      asOf: "2026-11-25T15:29:30.000Z",
      stale: false,
      alerts: [
        // The reading before 15:26:00 is 55 minutes earlier: the DISPO may have started before.
        { vicidialUser: "1006", fullName: "Agent Six", userGroup: "beta", kind: "dispo", status: "DISPO", pauseCode: null, secondsInStatus: 210, statusStartKnown: false, limitSec: 120 },
      ],
      limits: { pause: 900, wait: 600, dispo: 120 },
    });
  });

  it("uses the stored settings, and the team scope", async () => {
    const { get } = await setup((d) => d.settings.set("alerts.dispo_max_minutes", 5));
    expect((await get(`/alerts/live`)).body).toMatchObject({ alerts: [], limits: { dispo: 300 } });
    const scoped = await setup();
    expect((await scoped.get(`/alerts/live`, ids.lead)).body.alerts).toEqual([]); // 1006 is in beta
  });
});

describe("GET /api/callbacks", () => {
  it("due today, upcoming and missed; closed ones and old ones left out; counts per agent", async () => {
    const { get } = await setup(undefined, { [ids.manager]: ["callbacks.view"] });
    const { status, body } = await get(`/callbacks`);
    expect(status).toBe(200);
    expect(body.dueToday.map((c: { leadId: string }) => c.leadId)).toEqual(["70001", "70005"]);
    expect(body.upcoming.map((c: { leadId: string }) => c.leadId)).toEqual(["70002"]);
    expect(body.missed.map((c: { leadId: string }) => c.leadId)).toEqual(["70003"]);
    expect(body.dueToday[0]).toEqual({
      leadId: "70001",
      leadMasked: false,
      phone: "5550100001",
      callbackAt: "2026-11-25T18:00:00.000Z",
      vicidialUser: "1004",
      fullName: "Agent Four",
      status: "ACTIVE",
      comments: "Call after lunch",
      state: "due_today",
    });
    expect(body.perAgent).toEqual([
      { vicidialUser: "", fullName: null, dueToday: 1, upcoming: 0, missed: 0 },
      { vicidialUser: "1004", fullName: "Agent Four", dueToday: 1, upcoming: 1, missed: 0 },
      { vicidialUser: "1006", fullName: "Agent Six", dueToday: 0, upcoming: 0, missed: 1 },
    ]);
  });

  it("a team lead: own team only, no callbacks for anyone, masked", async () => {
    const { get } = await setup(undefined, { [ids.lead]: ["callbacks.view", "reports.export"] });
    const { body } = await get(`/callbacks`, ids.lead);
    expect(body.dueToday).toEqual([expect.objectContaining({ leadId: null, leadMasked: true, phone: "•••-•••-0001", comments: null })]);
    expect(body.missed).toEqual([]);
    const csv = await get(`/callbacks?format=csv`, ids.lead);
    expect(csv.body).not.toContain("5550100001");
    expect((csv.body as string).split("\r\n")[0]).toBe("state,callback (ET),callback (PKT),agent,name,lead,phone,callback status,comments");
  });

  it("CSV files start with the UTF-8 byte order mark (for Excel); fetch's text() hides it, so read the bytes", async () => {
    const { call } = await setup(undefined, { [ids.manager]: ["callbacks.view", "reports.export"] });
    const res = await call("/api/callbacks?format=csv", { token: tokenFor(ids.manager) });
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  it("needs callbacks.view", async () => {
    const { get } = await setup();
    expect((await get(`/callbacks`)).status).toBe(403);
  });
});

describe("GET /api/sync/health additions", () => {
  it("dispoCheck today and yesterday, live-floor gaps, and the banner", async () => {
    const { get } = await setup();
    const { body } = await get(`/sync/health`);
    expect(body.dispoCheck).toEqual([
      {
        day: "2026-11-25",
        available: true,
        ok: true,
        rows: [
          { status: "A", statusName: null, vicidial: 1, ours: 1, difference: 0, ok: true },
          { status: "N", statusName: "No Answer", vicidial: 1, ours: 1, difference: 0, ok: true },
          { status: "NI", statusName: null, vicidial: 1, ours: 1, difference: 0, ok: true },
          { status: "SALE", statusName: "Sale Made", vicidial: 1, ours: 1, difference: 0, ok: true },
        ],
      },
      { day: "2026-11-24", available: false, ok: true, rows: [] },
    ]);
    // From the start of the day (05:00Z) to the first live-floor run (15:29:00Z).
    expect(body.snapshotGaps).toEqual([{ start: "2026-11-25T05:00:00.000Z", end: "2026-11-25T15:29:00.000Z", seconds: 37740 }]);
    expect(body.banner).toBe(true); // most jobs never ran in this data
    expect(body.bannerReasons).toContain("job calls is late");
    expect(body.bannerReasons).not.toContain("job live-floor is late");
  });

  it("a status that differs too much makes the day not ok and adds a banner reason", async () => {
    const { get } = await setup((d) => d.dispoCounts.push({ statDate: "2026-11-25", campaignId: "MAIN", status: "B", count: 9 }));
    const { body } = await get(`/sync/health`);
    expect(body.dispoCheck[0]).toMatchObject({ ok: false });
    expect(body.dispoCheck[0].rows).toContainEqual({ status: "B", statusName: null, vicidial: 9, ours: 0, difference: -9, ok: false });
    expect(body.bannerReasons).toContain("VICIdial's disposition counts for 2026-11-25 differ from ours");
  });
});

describe("CSV of the list routes", () => {
  it("calls: every call of the filter, oldest first, masked like the JSON", async () => {
    const { get } = await setup(undefined, { [ids.lead]: ["reports.export"] });
    const res = await get(`/calls?${D}&format=csv`, ids.lead);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="calls-2026-11-25.csv"');
    const lines = (res.body as string).replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe(
      "started (ET),started (PKT),agent,campaign,list,phone,lead,recording length (s),call length (s),status,status name,outcome,hung up by,recording id",
    );
    expect(lines[1]).toBe("2026-11-25 09:00:00,2026-11-25 19:00:00,1004,MAIN,1001,•••-•••-0001,,120,88,SALE,Sale Made,appointment_set,AGENT,9101");
    expect(lines).toHaveLength(4); // alpha's 3 calls
  });

  it("agents daily and sync runs", async () => {
    const { get } = await setup(undefined, { [ids.manager]: ["reports.export"] });
    const days = await get(`/agents/daily?from=2026-11-24&to=2026-11-25&format=csv`);
    expect((days.body as string).replace(/^﻿/, "").trim().split("\r\n")).toEqual([
      "day,agent,name,calls,logged in (s),talk (s),pause (s),wait (s),dispo (s),dead (s)",
      "2026-11-24,1004,Agent Four,2,1000,100,500,300,60,40",
      "2026-11-25,1004,Agent Four,4,3600,600,1800,900,200,100",
      "2026-11-25,1006,Agent Six,3,2000,300,1000,500,150,50",
    ]);
    const runs = await get(`/sync/runs?format=csv`);
    expect((runs.body as string).split("\r\n")[1]).toBe("live-floor,2026-11-25 10:29:30,2026-11-25 20:29:30,2026-11-25 10:29:31,2026-11-25 20:29:31,success,2,,");
  });
});
