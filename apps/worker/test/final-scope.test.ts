// Task 03c Step B: lead history (lead_calls), leads, campaign and list of every call, hourly
// agent totals and the 2,000-row note. Fake dialer and store; masked fixture data.
import { describe, expect, it } from "vitest";
import {
  fromVicidialTime,
  parseAgentStatsExport,
  parseCallDispoReport,
  parseLeadAllInfo,
  parseLeadStatusSearch,
  parsePhoneNumberLog,
  parseRecordingLookup,
  VicidialError,
  type Lead,
  type Recording,
} from "@vici/shared";
import { syncAgentStats } from "../src/jobs/agent-stats";
import { syncCallbacksTransfers } from "../src/jobs/callbacks-transfers";
import { syncCalls } from "../src/jobs/calls";
import { syncCampaigns } from "../src/jobs/campaigns";
import { syncDispoReport } from "../src/jobs/dispo-report";
import {
  campaignNearCall,
  toHourStatRows,
  toLeadCallRows,
  toLeadRow,
  type CampaignReading,
  type SnapshotRow,
} from "../src/rows";
import { createExpiringSet } from "../src/expiring-set";
import { runJob } from "../src/run-job";
import { fakeContext } from "./fakes";
import { fixture } from "./helpers";

const DAY = "2026-11-19";
/** 13:00 Eastern on the fixture day. */
const NOW = new Date("2026-11-19T18:00:00Z");
const LOG = parsePhoneNumberLog(fixture("phone_number_log.json"));
const LEAD = parseLeadAllInfo(fixture("lead_all_info.json"))[0]!;
// Recordings of 1004 (fixture): 7485 10:27:36 lead 754974; 7556 12:31:32 and 7557 12:31:58,
// both lead 754993.
const RECORDINGS = parseRecordingLookup(fixture("recording_lookup.json"));

const snapshot = (user: string, at: string, campaignId: string | null = "MAIN"): SnapshotRow => ({
  vicidialUser: user,
  takenAt: fromVicidialTime(at),
  campaignId,
  status: "INCALL",
  pauseCode: null,
  subStatus: null,
  leadId: null,
  callId: null,
  callsToday: 1,
});

async function setup(vici: NonNullable<Parameters<typeof fakeContext>[0]>["vici"] = {}) {
  const fake = fakeContext({ now: NOW, vici });
  await fake.ctx.store.insertSnapshots([snapshot("1004", `${DAY} 10:00:00`)]);
  await syncAgentStats(fake.ctx, DAY);
  fake.calls.length = 0;
  return fake;
}

const asked = (calls: string[], prefix: string) => calls.filter((c) => c.startsWith(prefix));

/** Tests that run 150+ fake leads: more than the default 5 s on a busy machine (all files run in parallel). */
const HEAVY_TEST_MS = 20_000;

describe("rows: pure conversions", () => {
  it("toLeadCallRows keeps every log row once", () => {
    const rows = toLeadCallRows([...LOG, ...LOG]);
    expect(rows).toHaveLength(5);
    expect(rows[2]).toMatchObject({
      phone: "5550100001",
      callDate: fromVicidialTime("2026-11-19 10:27:44"),
      vicidialUser: "1004",
      callStatus: "N",
      lengthSec: 22,
      hangupReason: "CALLER",
      listId: "178",
      leadStatus: "DAIR",
    });
    expect(rows[4]!.lengthSec).toBeNull(); // length_in_sec "" in the fixture
  });

  it("toLeadRow: empty values are null, the last call time is UTC, entry_date from raw when sent", () => {
    const row = toLeadRow(LEAD);
    expect(row).toMatchObject({
      leadId: "754974",
      listId: "178",
      status: "DAIR",
      phone: "5550100001",
      vendorLeadCode: null,
      city: "Columbus",
      postalCode: null,
      email: null,
      calledCount: 4,
      lastLocalCallTime: new Date("2026-11-20T20:06:10Z"),
      entryDate: null,
    });
    const withEntry: Lead = { ...LEAD, raw: { ...LEAD.raw, entry_date: "2026-10-01 09:00:00" } };
    expect(toLeadRow(withEntry).entryDate).toEqual(new Date("2026-10-01T13:00:00Z"));
    expect(toLeadRow({ ...LEAD, raw: { ...LEAD.raw, entry_date: "0000-00-00 00:00:00" } }).entryDate).toBeNull();
    expect(toLeadRow({ ...LEAD, raw: { ...LEAD.raw, entry_date: "garbage" } }).entryDate).toBeNull();
    expect(toLeadRow({ ...LEAD, listId: "", phoneNumber: "" })).toMatchObject({ listId: null, phone: null });
  });

  it("toHourStatRows copies the day totals into one hour, and refuses a bad hour", () => {
    const stats = [{ user: "1003", calls: 3, talkSec: 10, pauseSec: 20, waitSec: 30, dispoSec: 4, deadSec: 1, loggedInSec: 65 }];
    const rows = toHourStatRows(stats as never, DAY, 13, NOW);
    expect(rows).toEqual([
      {
        vicidialUser: "1003",
        statDate: new Date("2026-11-19T00:00:00.000Z"),
        hour: 13,
        calls: 3,
        talkSec: 10,
        pauseSec: 20,
        waitSec: 30,
        dispoSec: 4,
        deadSec: 1,
        loggedInSec: 65,
        takenAt: NOW,
      },
    ]);
    expect(() => toHourStatRows([], DAY, 24, NOW)).toThrow("hour must be 0-23");
    expect(() => toHourStatRows([], DAY, -1, NOW)).toThrow();
  });

  it("campaignNearCall: the same agent's closest reading within 2 minutes; on a tie the earlier", () => {
    const at = (time: string) => fromVicidialTime(`${DAY} ${time}`);
    const reading = (user: string, time: string, campaignId: string): CampaignReading => ({
      vicidialUser: user,
      takenAt: at(time),
      campaignId,
    });
    const call = { vicidialUser: "1004", startedAt: at("10:00:00") };
    expect(campaignNearCall(call, [reading("1004", "10:01:00", "A"), reading("1004", "09:59:30", "B")])).toBe("B");
    expect(campaignNearCall(call, [reading("1004", "10:00:30", "LATER"), reading("1004", "09:59:30", "EARLIER")])).toBe(
      "EARLIER",
    );
    expect(campaignNearCall(call, [reading("1004", "10:02:00", "EDGE")])).toBe("EDGE");
    expect(campaignNearCall(call, [reading("1004", "10:02:01", "FAR")])).toBeNull();
    expect(campaignNearCall(call, [reading("1003", "10:00:00", "OTHER")])).toBeNull();
    expect(campaignNearCall(call, [])).toBeNull();
  });
});

describe("calls: lead history and leads", () => {
  it("keeps every row of each phone log read in lead_calls, without duplicates", async () => {
    const { ctx, tables } = await setup();
    await syncCalls(ctx, DAY);
    // Both phones get the fixture log (5 rows of 5550100001): one lead_calls row each.
    expect(tables.leadCalls.size).toBe(5);
    await syncCalls(ctx, DAY);
    expect(tables.leadCalls.size).toBe(5);
  });

  it("reads each lead of the day once, and not again on the next run", async () => {
    const { ctx, tables, calls } = await setup();
    const first = await syncCalls(ctx, DAY);
    expect(first.problems).toEqual([]);
    expect(asked(calls, "lead_all_info")).toEqual(["lead_all_info 754974", "lead_all_info 754993"]);
    expect([...tables.leads.keys()].sort()).toEqual(["754974", "754993"]);

    calls.length = 0;
    await syncCalls(ctx, DAY);
    expect(asked(calls, "lead_all_info")).toEqual([]);
  });

  it("reads a known lead again when a new call for it arrives (once per run)", async () => {
    let recordings: Recording[] = RECORDINGS;
    const { ctx, calls } = await setup({ recordingLookup: async (user: string) => (user === "1004" ? recordings : []) });
    await syncCalls(ctx, DAY);
    calls.length = 0;
    // Two new calls of lead 754993 arrive.
    recordings = [
      ...RECORDINGS,
      { ...RECORDINGS[1]!, recordingId: "7600", startedAt: fromVicidialTime(`${DAY} 12:40:00`) },
      { ...RECORDINGS[1]!, recordingId: "7601", startedAt: fromVicidialTime(`${DAY} 12:45:00`) },
    ];
    await syncCalls(ctx, DAY);
    expect(asked(calls, "lead_all_info")).toEqual(["lead_all_info 754993"]);
  });

  it("a lead VICIdial does not know is a note, not a problem", async () => {
    const { ctx, tables } = await setup({
      leadAllInfo: async (leadId: string) => (leadId === "754974" ? [LEAD] : []),
    });
    const outcome = await runJob(ctx, "calls", () => syncCalls(ctx, DAY));
    expect(outcome).toMatchObject({ ok: true, error: null });
    expect(outcome.notes).toBe("lead_all_info lead 754993: not found");
    expect([...tables.leads.keys()]).toEqual(["754974"]);
  });

  it("an error for one lead is a problem with its id only (no personal data); the others go on", async () => {
    const { ctx, tables } = await setup({
      leadAllInfo: async (leadId: string) => {
        if (leadId === "754974") throw new VicidialError("lead_all_info", "parse", "unexpected answer");
        return [{ ...LEAD, leadId }];
      },
    });
    const result = await syncCalls(ctx, DAY);
    expect(result.problems).toEqual(["lead_all_info lead 754974: parse: unexpected answer"]);
    expect([...tables.leads.keys()]).toEqual(["754993"]);
    const text = [...result.problems, ...result.notes].join(" ");
    for (const pii of ["Clinic", "Example Ave", "5550100001"]) expect(text).not.toContain(pii);
  });

  it("stops reading leads when the dialer cannot be reached", async () => {
    let leadRequests = 0;
    const { ctx } = await setup({
      leadAllInfo: async () => {
        leadRequests++;
        throw new VicidialError("lead_all_info", "network", "request failed");
      },
    });
    const result = await syncCalls(ctx, DAY);
    expect(result.problems).toEqual(["lead_all_info: network: request failed; leads stopped for this run"]);
    expect(leadRequests).toBe(1); // two leads wanted, stopped after the first
  });

  it("does not read leads at all when the phone logs already found the dialer down", async () => {
    let leadRequests = 0;
    const { ctx } = await setup({
      phoneNumberLog: async () => {
        throw new VicidialError("phone_number_log", "timeout", "no answer within 20 s");
      },
      leadAllInfo: async () => {
        leadRequests++;
        return [];
      },
    });
    await syncCalls(ctx, DAY);
    expect(leadRequests).toBe(0);
  });

  it("reads at most 150 leads per run; the rest is a note and comes on the next run", async () => {
    const many: Recording[] = Array.from({ length: 152 }, (_, i) => ({
      ...RECORDINGS[0]!,
      recordingId: `r${i}`,
      leadId: String(800_000 + i),
    }));
    const { ctx, tables } = await setup({ recordingLookup: async (user: string) => (user === "1004" ? many : []) });
    const first = await syncCalls(ctx, DAY);
    expect(first.notes).toContain("lead_all_info: 2 lead(s) left for the next run");
    expect(tables.leads.size).toBe(150);
    const second = await syncCalls(ctx, DAY);
    expect(second.notes).not.toContain("lead_all_info: 2 lead(s) left for the next run");
    expect(tables.leads.size).toBe(152);
  }, HEAVY_TEST_MS);
});

describe("calls: campaign and list", () => {
  it("sets the campaign from the closest reading within 2 minutes; others stay null", async () => {
    const { ctx, tables } = await setup();
    await ctx.store.insertSnapshots([
      snapshot("1004", `${DAY} 10:28:30`, "MAIN"), // 54 s after 7485
      snapshot("1004", `${DAY} 12:34:30`, "OTHER"), // 178 s after 7556, 152 s after 7557
    ]);
    await syncCalls(ctx, DAY);
    expect(tables.calls.get("7485")!.campaignId).toBe("MAIN");
    expect(tables.calls.get("7556")!.campaignId).toBeNull();
    expect(tables.calls.get("7557")!.campaignId).toBeNull();
  });

  it("never changes a campaign that is already set", async () => {
    const { ctx, tables } = await setup();
    await ctx.store.insertSnapshots([snapshot("1004", `${DAY} 10:28:00`, "MAIN")]);
    await syncCalls(ctx, DAY);
    await ctx.store.insertSnapshots([snapshot("1004", `${DAY} 10:27:36`, "NEWER")]);
    await syncCalls(ctx, DAY);
    expect(tables.calls.get("7485")!.campaignId).toBe("MAIN");
  });

  it("gives calls without a matched log row the list of their lead; a matched row's list stays", async () => {
    const { ctx, tables } = await setup({ leadAllInfo: async (leadId: string) => [{ ...LEAD, leadId, listId: "999" }] });
    await syncCalls(ctx, DAY);
    expect(tables.calls.get("7485")!.listId).toBe("178"); // from its log row
    expect(tables.calls.get("7556")!.listId).toBe("999"); // from lead 754993
    expect(tables.calls.get("7557")!.listId).toBe("999");
  });

  it("an outcome without a list keeps the list the call already has", async () => {
    let log = LOG.filter(() => false); // run 1: no log rows yet, so no outcome
    const { ctx, tables } = await setup({
      phoneNumberLog: async () => log,
      leadAllInfo: async (leadId: string) => [{ ...LEAD, leadId, listId: "999" }],
    });
    await syncCalls(ctx, DAY);
    expect(tables.calls.get("7485")).toMatchObject({ status: null, listId: "999" }); // from its lead
    // Run 2: the matching log row arrives, without a list id.
    log = LOG.map((row) => ({ ...row, listId: null }));
    await syncCalls(ctx, DAY);
    expect(tables.calls.get("7485")).toMatchObject({ status: "N", listId: "999" });
  });
});

describe("agent-stats: hours", () => {
  it("writes today's totals into the current Eastern hour; a later run in the hour wins", async () => {
    let calls = 99;
    const { ctx, tables } = fakeContext({
      now: NOW, // 13:00 Eastern
      vici: {
        agentStatsExport: async () =>
          parseAgentStatsExport(fixture("agent_stats_export.json")).map((s) => ({
            ...s,
            calls: s.user === "1003" ? calls : s.calls,
          })),
      },
    });
    await syncAgentStats(ctx, DAY);
    calls = 105;
    await syncAgentStats(ctx, DAY);
    expect([...tables.hourStats.keys()].sort()).toEqual(["1003 2026-11-19 13", "1007 2026-11-19 13"]);
    const day1003 = [...tables.dailyStats.values()].find((row) => row.vicidialUser === "1003")!;
    expect(tables.hourStats.get("1003 2026-11-19 13")).toMatchObject({
      hour: 13,
      calls: 105,
      talkSec: day1003.talkSec,
      loggedInSec: day1003.loggedInSec,
      takenAt: NOW,
    });
    expect(day1003.loggedInSec).toBeGreaterThan(0);
  });

  it("never writes hours for a past day (nightly re-sync)", async () => {
    const { ctx, tables } = fakeContext({ now: new Date("2026-11-20T08:00:00Z") });
    await syncAgentStats(ctx, DAY);
    expect(tables.dailyStats.size).toBe(2);
    expect(tables.hourStats.size).toBe(0);
  });
});

describe("callbacks-transfers: the 2,000-row limit", () => {
  const lead = parseLeadStatusSearch(fixture("lead_status_search.txt"))[0]!;
  const leads = (n: number) => Array.from({ length: n }, (_, i) => ({ ...lead, leadId: String(900_000 + i) }));

  it("adds a note when a search answers 2,000 rows (the run stays a success)", async () => {
    const { ctx } = fakeContext({
      now: NOW,
      vici: { leadStatusSearch: async (status: string) => (status === "XFER" ? leads(2000) : []) },
    });
    const outcome = await runJob(ctx, "callbacks-transfers", () => syncCallbacksTransfers(ctx, DAY));
    expect(outcome).toMatchObject({ ok: true, error: null, noteCount: 1 });
    expect(outcome.notes).toBe("lead_status_search XFER: 2,000 rows, the list may be cut off");
  });

  it("no note below 2,000 rows", async () => {
    const { ctx } = fakeContext({ now: NOW, vici: { leadStatusSearch: async () => leads(1999) } });
    expect((await syncCallbacksTransfers(ctx, DAY)).notes).toEqual([]);
  });
});

describe("dispo-report", () => {
  const counts = (rows: { campaignId: string; status: string; count: number }[]) =>
    rows.map((r) => `${r.campaignId} ${r.status} ${r.count}`).sort();

  it("asks for the day and every known campaign, and keeps the non-zero counts", async () => {
    const { ctx, tables, calls } = fakeContext({ now: NOW });
    await syncCampaigns(ctx);
    calls.length = 0;
    const result = await syncDispoReport(ctx, "2026-11-25");
    expect(calls).toEqual(["call_dispo_report 2026-11-25 2026-11-25 MAIN"]);
    expect(result).toEqual({ rows: 9, problems: [], notes: [] });
    expect(counts(tables.dispoCounts)).toEqual(
      ["MAIN A 7", "MAIN B 10", "MAIN CALLBK 7", "MAIN DAIR 17", "MAIN DC 3", "MAIN DONEM 1", "MAIN INCALL 3", "MAIN N 14", "MAIN NI 1"].sort(),
    );
    expect(tables.dispoCounts.every((r) => r.statDate.toISOString() === "2026-11-25T00:00:00.000Z")).toBe(true);
  });

  it("replaces the day's rows: a status that dropped out of the report is gone; other days stay", async () => {
    let answer = parseCallDispoReport(fixture("call_dispo_report.txt"));
    const { ctx, tables } = fakeContext({ now: NOW, vici: { callDispoReport: async () => answer } });
    await syncCampaigns(ctx);
    await syncDispoReport(ctx, "2026-11-24");
    await syncDispoReport(ctx, "2026-11-25");
    // Later the 3 INCALL calls ended as N.
    answer = parseCallDispoReport("CAMPAIGN,TOTAL CALLS,N,INCALL\nMAIN,17,17,0\nTOTAL,17,17,0\n");
    await syncDispoReport(ctx, "2026-11-25");
    const day = (d: string) => tables.dispoCounts.filter((r) => r.statDate.toISOString().startsWith(d));
    expect(counts(day("2026-11-25"))).toEqual(["MAIN N 17"]);
    expect(day("2026-11-24")).toHaveLength(9);
  });

  it("asks nothing and notes it when no campaign is known yet", async () => {
    const { ctx, calls } = fakeContext({ now: NOW });
    const result = await syncDispoReport(ctx, "2026-11-25");
    expect(result).toEqual({ rows: 0, problems: [], notes: ["call_dispo_report: no campaigns yet, nothing asked"] });
    expect(calls).toEqual([]);
  });

  it("leaves out a campaign id with a dash (the report joins ids with dashes)", async () => {
    const asked: string[][] = [];
    const { ctx } = fakeContext({
      now: NOW,
      vici: {
        callDispoReport: async (_from: string, _to: string, ids: readonly string[]) => {
          asked.push([...ids]);
          return [];
        },
      },
    });
    await ctx.store.upsertCampaigns([
      { campaignId: "MAIN", name: null, active: true, dialMethod: null, raw: {} },
      { campaignId: "OLD-1", name: null, active: false, dialMethod: null, raw: {} },
    ]);
    const result = await syncDispoReport(ctx, "2026-11-25");
    expect(asked).toEqual([["MAIN"]]);
    expect(result.notes).toEqual(["call_dispo_report: 1 campaign(s) with characters it cannot take were left out"]);
  });

  it("a failed request fails the run (nothing is replaced)", async () => {
    const { ctx, tables } = fakeContext({
      now: NOW,
      vici: {
        callDispoReport: async () => {
          throw new VicidialError("call_dispo_report", "permission", "USER DOES NOT HAVE PERMISSION TO VIEW STATS");
        },
      },
    });
    await syncCampaigns(ctx);
    tables.dispoCounts.push({ statDate: new Date("2026-11-25T00:00:00Z"), campaignId: "MAIN", status: "N", count: 4 });
    const outcome = await runJob(ctx, "dispo-report", () => syncDispoReport(ctx, "2026-11-25"));
    expect(outcome).toMatchObject({ ok: false, error: "permission: USER DOES NOT HAVE PERMISSION TO VIEW STATS" });
    expect(tables.dispoCounts).toHaveLength(1);
  });
});

describe("leads: not found remembered 24 h; no limit in sync:once", () => {
  it("expiring set: an entry lives exactly its time", () => {
    const set = createExpiringSet(24 * 60 * 60_000);
    const t0 = new Date("2026-11-30T10:00:00Z");
    set.add("1", t0);
    expect(set.has("1", new Date("2026-12-01T09:59:59Z"))).toBe(true);
    expect(set.has("1", new Date("2026-12-01T10:00:00Z"))).toBe(false);
    expect(set.size(new Date("2026-12-01T10:00:00Z"))).toBe(0);
  });

  it("a lead VICIdial did not know is not asked again for 24 h: one short note instead", async () => {
    let now = NOW;
    let asked = 0;
    const fake = fakeContext({
      now: NOW,
      vici: {
        leadAllInfo: async (leadId: string) => {
          asked++;
          return leadId === "754974" ? [LEAD] : [];
        },
      },
    });
    const ctx = { ...fake.ctx, now: () => now, leadsNotFound: createExpiringSet(24 * 60 * 60_000) };
    await ctx.store.insertSnapshots([snapshot("1004", `${DAY} 10:00:00`)]);
    await syncAgentStats(ctx, DAY);

    const first = await syncCalls(ctx, DAY);
    expect(first.notes).toContain("lead_all_info lead 754993: not found");
    expect(asked).toBe(2);

    asked = 0;
    const second = await syncCalls(ctx, DAY);
    expect(second.notes).toContain("lead_all_info: 1 lead(s) VICIdial did not know in the last 24 h, not asked again");
    expect(second.notes).not.toContain("lead_all_info lead 754993: not found");
    expect(asked).toBe(0);

    now = new Date(NOW.getTime() + 24 * 60 * 60_000); // a day later: asked once more
    asked = 0;
    await syncCalls(ctx, DAY);
    expect(asked).toBe(1);
  });

  it("leadsPerRun null (sync:once): every lead of the day in one run", async () => {
    const many: Recording[] = Array.from({ length: 152 }, (_, i) => ({ ...RECORDINGS[0]!, recordingId: `r${i}`, leadId: String(800_000 + i) }));
    const fake = await setup({ recordingLookup: async (user: string) => (user === "1004" ? many : []) });
    const result = await syncCalls({ ...fake.ctx, leadsPerRun: null }, DAY);
    expect(fake.tables.leads.size).toBe(152);
    expect(result.notes.some((n) => n.includes("left for the next run"))).toBe(false);
  }, HEAVY_TEST_MS);
});
