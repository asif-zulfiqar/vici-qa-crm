import { describe, expect, it } from "vitest";
import { safeHexColor, statusTone } from "../src/lib/status";

describe("statusTone", () => {
  it.each([
    ["READY", "waiting"],
    ["CLOSER", "waiting"],
    ["INCALL", "incall"],
    ["QUEUE", "incall"],
    ["PAUSED", "paused"],
    ["DISPO", "dispo"],
    ["DEAD", "dead"],
    ["incall", "incall"],
    ["SOMETHING", "other"],
    [null, "other"],
  ] as const)("%s -> %s", (status, tone) => {
    expect(statusTone(status)).toBe(tone);
  });
});

describe("safeHexColor", () => {
  it("accepts plain hex colours", () => {
    expect(safeHexColor("#22c55e")).toBe("#22c55e");
    expect(safeHexColor(" #2C5 ")).toBe("#2C5");
  });

  it.each(["green", "#12345", "rgb(0,0,0)", "#22c55e; background:url(x)", "", null, undefined])(
    "refuses %s",
    (value) => {
      expect(safeHexColor(value)).toBeNull();
    },
  );
});
