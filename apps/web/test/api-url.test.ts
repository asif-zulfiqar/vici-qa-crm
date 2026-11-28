import { describe, expect, it } from "vitest";
import { buildApiUrl, fileNameFromDisposition, isCsvResponse } from "../src/lib/api-url";

describe("buildApiUrl", () => {
  it("puts /api in front of the path", () => {
    expect(buildApiUrl("/me")).toBe("/api/me");
  });

  it("leaves out empty values and keeps 0 and false", () => {
    expect(buildApiUrl("/calls", { agent: "", team: undefined, campaign: null, page: 0, mine: false })).toBe(
      "/api/calls?page=0&mine=false",
    );
  });

  it("encodes values", () => {
    expect(buildApiUrl("/calls", { status: "A B&C" })).toBe("/api/calls?status=A+B%26C");
  });
});

describe("isCsvResponse", () => {
  it("accepts text/csv with or without a charset", () => {
    expect(isCsvResponse("text/csv")).toBe(true);
    expect(isCsvResponse("text/csv; charset=utf-8")).toBe(true);
    expect(isCsvResponse("TEXT/CSV")).toBe(true);
  });

  it("refuses JSON or nothing (a route that does not export yet)", () => {
    expect(isCsvResponse("application/json; charset=utf-8")).toBe(false);
    expect(isCsvResponse(null)).toBe(false);
  });
});

describe("fileNameFromDisposition", () => {
  it("reads a quoted or plain file name", () => {
    expect(fileNameFromDisposition('attachment; filename="agents-2026-11-20_2026-11-26.csv"')).toBe("agents-2026-11-20_2026-11-26.csv");
    expect(fileNameFromDisposition("attachment; filename=calls.csv")).toBe("calls.csv");
  });

  it("prefers the encoded filename*", () => {
    expect(fileNameFromDisposition("attachment; filename=\"x.csv\"; filename*=UTF-8''calls%20today.csv")).toBe("calls-today.csv");
  });

  it("keeps only safe characters and never a path", () => {
    expect(fileNameFromDisposition('attachment; filename="../../etc/passwd"')).toBe("etc-passwd");
    expect(fileNameFromDisposition('attachment; filename="a<b>.csv"')).toBe("a-b-.csv");
  });

  it("is null without a usable name", () => {
    expect(fileNameFromDisposition(null)).toBeNull();
    expect(fileNameFromDisposition("attachment")).toBeNull();
    expect(fileNameFromDisposition('attachment; filename=""')).toBeNull();
    expect(fileNameFromDisposition("attachment; filename*=UTF-8''%E0%A4%A")).toBeNull();
  });
});
