// call_dispo_report: the parser on the real (saved) answer of our dialer, odd shapes, and the
// client's request.
import { describe, expect, it, vi } from "vitest";
import { createVicidialClient } from "../src/vicidial/client";
import { parseCallDispoReport } from "../src/vicidial/parsers/call-dispo-report";
import { fixture } from "./helpers";

describe("parseCallDispoReport", () => {
  it("reads the saved answer of 25 Nov: one campaign, every status column, TOTAL left out", () => {
    expect(parseCallDispoReport(fixture("call_dispo_report.txt"))).toEqual([
      {
        campaignId: "MAIN",
        totalCalls: 63,
        statuses: [
          { status: "A", count: 7 },
          { status: "B", count: 10 },
          { status: "CALLBK", count: 7 },
          { status: "DAIR", count: 17 },
          { status: "DC", count: 3 },
          { status: "DONEM", count: 1 },
          { status: "INCALL", count: 3 },
          { status: "N", count: 14 },
          { status: "NI", count: 1 },
        ],
      },
    ]);
  });

  it("accepts Windows line endings, blank lines and spaces around cells", () => {
    const body = "CAMPAIGN,TOTAL CALLS,N,NI\r\n\r\nMAIN, 5 ,3,2\r\nOTHER,1,1,0\r\nTOTAL,6,4,2\r\n";
    expect(parseCallDispoReport(body)).toEqual([
      { campaignId: "MAIN", totalCalls: 5, statuses: [{ status: "N", count: 3 }, { status: "NI", count: 2 }] },
      { campaignId: "OTHER", totalCalls: 1, statuses: [{ status: "N", count: 1 }, { status: "NI", count: 0 }] },
    ]);
  });

  it("an empty answer or a header without rows is no rows", () => {
    expect(parseCallDispoReport("")).toEqual([]);
    expect(parseCallDispoReport("CAMPAIGN,TOTAL CALLS\nTOTAL,0\n")).toEqual([]);
    expect(parseCallDispoReport("CAMPAIGN,TOTAL CALLS\nMAIN,0\nTOTAL,0\n")).toEqual([
      { campaignId: "MAIN", totalCalls: 0, statuses: [] },
    ]);
  });

  it("refuses shapes it does not know, without repeating values", () => {
    const bad: [string, string][] = [
      ["campaign_id,total\nMAIN,1", "the first line"],
      ["CAMPAIGN,TOTAL CALLS,N\nMAIN,1", "2 columns, the header has 3"],
      ["CAMPAIGN,TOTAL CALLS,N\nMAIN,1,x", "line 2, column 3: expected a whole number"],
      ["CAMPAIGN,TOTAL CALLS,N\nMAIN,1,1 (100.0%)", "expected a whole number"],
      ["CAMPAIGN,TOTAL CALLS,N,N\nMAIN,2,1,1", "a status appears twice"],
      ["CAMPAIGN,TOTAL CALLS,N A\nMAIN,1,1", "header column 3"],
    ];
    for (const [body, message] of bad) {
      expect(() => parseCallDispoReport(body), body).toThrow(message);
    }
  });

  it("turns ERROR answers into the usual errors", () => {
    expect(() => parseCallDispoReport("ERROR: call_dispo_report USER DOES NOT HAVE PERMISSION TO VIEW STATS")).toThrow(
      expect.objectContaining({ kind: "permission" }),
    );
    expect(() => parseCallDispoReport("ERROR: NO FUNCTION SPECIFIED")).toThrow(expect.objectContaining({ kind: "not_available" }));
  });
});

describe("client.callDispoReport", () => {
  function fakeClient(body: string) {
    const sent: URLSearchParams[] = [];
    const fetchFn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      sent.push(new URLSearchParams(String(init?.body)));
      return new Response(body, { status: 200 });
    });
    const vici = createVicidialClient({
      baseUrl: "https://dialer.example.test/vicidial",
      user: "apiuser",
      pass: "Fake&Pass1",
      source: "vici-crm",
      fetch: fetchFn as unknown as typeof fetch,
      minIntervalMs: 0,
      retryDelaysMs: [0, 0],
    });
    return { vici, sent };
  }

  it("sends the campaigns joined with a dash, the days and status_breakdown=1 (no stage=json)", async () => {
    const { vici, sent } = fakeClient(fixture("call_dispo_report.txt"));
    const rows = await vici.callDispoReport("2026-11-25", "2026-11-25", ["MAIN", "OTHER_1"]);
    expect(rows).toHaveLength(1);
    expect(Object.fromEntries(sent[0]!)).toEqual({
      campaigns: "MAIN-OTHER_1",
      query_date: "2026-11-25",
      end_date: "2026-11-25",
      status_breakdown: "1",
      source: "vici-crm",
      user: "apiuser",
      pass: "Fake&Pass1",
      function: "call_dispo_report",
    });
  });

  it("checks its inputs before sending anything (a dash in a campaign id breaks the list)", async () => {
    const { vici, sent } = fakeClient("");
    for (const call of [
      () => vici.callDispoReport("2026-11-25", "2026-11-25", ["MAIN-2"]),
      () => vici.callDispoReport("2026-11-25", "2026-11-25", []),
      () => vici.callDispoReport("2026-11-26", "2026-11-25", ["MAIN"]),
      () => vici.callDispoReport("25-11-2026", "2026-11-25", ["MAIN"]),
    ]) {
      await expect(call()).rejects.toMatchObject({ kind: "invalid_params" });
    }
    expect(sent).toHaveLength(0);
  });
});
