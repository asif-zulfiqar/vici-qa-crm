import { describe, expect, it } from "vitest";
import {
  callsApiQuery,
  callsCsvQuery,
  describeCallsExtras,
  outcomeFilterOptions,
  parseCallsParams,
} from "../src/lib/calls-query";
import { parseFilters } from "../src/lib/filters";
import { choiceParam, intParam, isRecordingId, patchParams } from "../src/lib/url-params";

const params = (query: string) => new URLSearchParams(query);

describe("parseCallsParams", () => {
  it("reads the page's own filters", () => {
    expect(parseCallsParams(params("status=NI&outcome=sale&minLengthSec=60&hasStatus=yes&page=2&call=9166"))).toEqual({
      status: "NI",
      outcome: "sale",
      minLengthSec: 60,
      hasStatus: "yes",
      page: 2,
      call: "9166",
    });
  });

  it("drops bad values instead of sending them to the API", () => {
    expect(parseCallsParams(params("minLengthSec=-1&hasStatus=maybe&page=x&call=../etc"))).toEqual({
      status: "",
      outcome: "",
      minLengthSec: undefined,
      hasStatus: "",
      page: 1,
      call: null,
    });
    expect(parseCallsParams(params("minLengthSec=86401")).minLengthSec).toBeUndefined();
    expect(parseCallsParams(params("minLengthSec=1.5")).minLengthSec).toBeUndefined();
  });
});

describe("callsApiQuery", () => {
  it("sends the global filters, the page filters and paging", () => {
    const filters = parseFilters(params("from=2026-11-20&to=2026-11-26&agent=1004&period=week"), "2026-11-27");
    const query = callsApiQuery(filters, parseCallsParams(params("minLengthSec=0&page=3")));
    expect(query).toEqual({
      from: "2026-11-20",
      to: "2026-11-26",
      agent: "1004",
      team: "",
      campaign: "",
      status: "",
      outcome: "",
      minLengthSec: 0,
      hasStatus: "",
      page: 3,
      pageSize: 50,
    });
  });
});

describe("callsCsvQuery", () => {
  it("sends the same filters without paging", () => {
    const filters = parseFilters(params("from=2026-11-20&to=2026-11-26"), "2026-11-27");
    const query = callsCsvQuery(filters, parseCallsParams(params("outcome=appointment&page=3")));
    expect(query).not.toHaveProperty("page");
    expect(query).not.toHaveProperty("pageSize");
    expect(query).toMatchObject({ from: "2026-11-20", to: "2026-11-26", outcome: "appointment" });
  });
});

describe("outcomeFilterOptions", () => {
  it("lists active categories first, then inactive ones marked", () => {
    expect(
      outcomeFilterOptions([
        { key: "old", name: "Old outcome", active: false },
        { key: "appointment", name: "Appointment set", active: true },
        { key: "callback", name: "Callback", active: true },
      ]),
    ).toEqual([
      { value: "appointment", label: "Appointment set" },
      { value: "callback", label: "Callback" },
      { value: "old", label: "Old outcome (inactive)" },
    ]);
  });
});

describe("describeCallsExtras", () => {
  it("uses the outcome's name when it is known", () => {
    expect(describeCallsExtras(parseCallsParams(params("outcome=appointment")), "Appointment set")).toEqual([
      "Outcome Appointment set",
    ]);
    expect(describeCallsExtras(parseCallsParams(params("outcome=appointment")))).toEqual(["Outcome appointment"]);
  });

  it("names each page filter", () => {
    expect(describeCallsExtras(parseCallsParams(params("status=NI&minLengthSec=30&hasStatus=no")))).toEqual([
      "Status NI",
      "Min length 30 s",
      "Without a status yet",
    ]);
  });
});

describe("url params", () => {
  it("patchParams sets and removes values and resets the page", () => {
    expect(patchParams(params("agent=1004&page=4&call=1"), { status: "NI", call: null }).toString()).toBe(
      "agent=1004&status=NI",
    );
  });

  it("patchParams can keep the page (opening a call) or set it", () => {
    expect(patchParams(params("page=4"), { call: "77" }, { keepPage: true }).toString()).toBe("page=4&call=77");
    expect(patchParams(params("page=4"), { page: 5 }).toString()).toBe("page=5");
  });

  it("intParam and choiceParam check their values", () => {
    expect(intParam(params("n=07"), "n", 0, 10)).toBe(7);
    expect(intParam(params("n="), "n", 0, 10)).toBeUndefined();
    expect(choiceParam(params("s=failed"), "s", ["running", "failed"] as const)).toBe("failed");
    expect(choiceParam(params("s=x"), "s", ["running"] as const)).toBe("");
  });

  it("isRecordingId follows the API rule", () => {
    expect(isRecordingId("M1201559390000755283")).toBe(true);
    expect(isRecordingId("a b")).toBe(false);
    expect(isRecordingId("x".repeat(41))).toBe(false);
    expect(isRecordingId(null)).toBe(false);
  });
});
