import { describe, expect, it } from "vitest";
import { issuesToRowErrors, newRow, parseCodes, rowsToShifts, shiftsToRows, rowsToLooseValue, valueToRows, type ShiftRow } from "../src/lib/shifts";

const value = {
  sales: { startEastern: "10:00", lateGraceMinutes: 5, allowedBreakMinutes: 45, breakPauseCodes: ["BREAK", "LUNCH"] },
  "*": { startEastern: "09:00", lateGraceMinutes: 10, allowedBreakMinutes: 60, breakPauseCodes: [] },
  agents: { startEastern: "08:30", lateGraceMinutes: 0, allowedBreakMinutes: 30, breakPauseCodes: ["BRK"] },
};

const row = (over: Partial<ShiftRow>): ShiftRow => ({
  id: over.team ?? "*",
  team: "*",
  startEastern: "09:00",
  lateGraceMinutes: "10",
  allowedBreakMinutes: "60",
  breakPauseCodes: "",
  ...over,
});

describe("shiftsToRows", () => {
  it('puts "*" first, then the teams A-Z, with text values', () => {
    const rows = shiftsToRows(value);
    expect(rows.map((r) => r.team)).toEqual(["*", "agents", "sales"]);
    expect(rows[2]).toMatchObject({ startEastern: "10:00", lateGraceMinutes: "5", breakPauseCodes: "BREAK, LUNCH" });
  });
});

describe("rowsToShifts", () => {
  it("gives back the same value (round trip)", () => {
    expect(rowsToShifts(shiftsToRows(value))).toEqual({ ok: true, value });
  });

  it("trims teams and splits pause codes", () => {
    const result = rowsToShifts([row({}), row({ id: "a", team: " agents ", breakPauseCodes: "BREAK,LUNCH  BREAK" })]);
    expect(result).toEqual({
      ok: true,
      value: {
        "*": value["*"],
        agents: { startEastern: "09:00", lateGraceMinutes: 10, allowedBreakMinutes: 60, breakPauseCodes: ["BREAK", "LUNCH"] },
      },
    });
  });

  it("does not turn an empty number field into 0", () => {
    const result = rowsToShifts([row({ lateGraceMinutes: "", allowedBreakMinutes: "1.5" })]);
    expect(result).toMatchObject({
      ok: false,
      rowErrors: { "*": { lateGraceMinutes: "Required", allowedBreakMinutes: "Must be a whole number" } },
    });
  });

  it("checks ranges and the time with the API's schema", () => {
    const result = rowsToShifts([row({ startEastern: "25:00", lateGraceMinutes: "121", allowedBreakMinutes: "-1" })]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const errors = result.rowErrors["*"]!;
    expect(errors.startEastern).toMatch(/HH:MM/);
    expect(errors.lateGraceMinutes).toBeTruthy();
    expect(errors.allowedBreakMinutes).toBeTruthy();
  });

  it("names a bad pause code", () => {
    const result = rowsToShifts([row({ breakPauseCodes: "BREAK LUNCH!" })]);
    expect(result).toMatchObject({ ok: false, rowErrors: { "*": { breakPauseCodes: '"LUNCH!" is not a pause code' } } });
  });

  it("refuses empty, invalid and repeated teams", () => {
    const result = rowsToShifts([
      row({}),
      row({ id: "e", team: " " }),
      row({ id: "b", team: "-bad" }),
      row({ id: "d1", team: "agents" }),
      row({ id: "d2", team: "agents" }),
    ]);
    expect(result).toMatchObject({
      ok: false,
      rowErrors: {
        e: { team: "Enter a team (user group)" },
        b: { team: expect.stringMatching(/starting with a letter/) },
        d2: { team: "This team is already in the table" },
      },
    });
    if (!result.ok) expect(result.rowErrors.d1).toBeUndefined();
  });

  it('needs the "*" row', () => {
    expect(rowsToShifts([row({ id: "a", team: "agents" })])).toMatchObject({
      ok: false,
      tableError: 'The "*" row (every team not listed) is required.',
    });
  });
});

describe("issuesToRowErrors", () => {
  const rows = [row({ id: "star" }), row({ id: "t1", team: "team" }), row({ id: "t2", team: "team.night" })];

  it("puts API issues on the right row and field, even for a team with a dot", () => {
    const result = issuesToRowErrors(
      [
        { path: "body.value.team.night.startEastern", message: "must be HH:MM (24 hours, US Eastern)" },
        { path: "body.value.team.lateGraceMinutes", message: "too big" },
        { path: "body.value.*.breakPauseCodes.0", message: "is not a pause code" },
        { path: "body.value", message: 'must have a "*" entry: the shift of every team not listed' },
      ],
      rows,
    );
    expect(result.rowErrors).toEqual({
      t2: { startEastern: "Must be HH:MM (24 hours, US Eastern)" },
      t1: { lateGraceMinutes: "Too big" },
      star: { breakPauseCodes: "Is not a pause code" },
    });
    expect(result.tableError).toBe('Must have a "*" entry: the shift of every team not listed');
  });
});

describe("valueToRows", () => {
  it("reads a JSON value into rows, '*' first", () => {
    const rows = valueToRows(value)!;
    expect(rows.map((r) => r.team)).toEqual(["*", "agents", "sales"]);
    expect(rowsToShifts(rows)).toEqual({ ok: true, value });
  });

  it("keeps odd fields as text so the table shows them as wrong", () => {
    const rows = valueToRows({ "*": { startEastern: 900, lateGraceMinutes: "x" } })!;
    expect(rows[0]).toMatchObject({ startEastern: "900", lateGraceMinutes: "x", allowedBreakMinutes: "", breakPauseCodes: "" });
    expect(rowsToShifts(rows).ok).toBe(false);
  });

  it("is null for something that is not an object of teams", () => {
    expect(valueToRows([1, 2])).toBeNull();
    expect(valueToRows("x")).toBeNull();
    expect(valueToRows(null)).toBeNull();
  });
});

describe("rowsToLooseValue", () => {
  it("keeps what was typed, numbers as numbers", () => {
    expect(rowsToLooseValue([row({ lateGraceMinutes: "5", allowedBreakMinutes: "abc", breakPauseCodes: "BREAK, LUNCH" })])).toEqual({
      "*": { startEastern: "09:00", lateGraceMinutes: 5, allowedBreakMinutes: "abc", breakPauseCodes: ["BREAK", "LUNCH"] },
    });
  });

  it("a valid table gives the same value as rowsToShifts", () => {
    const rows = shiftsToRows(value);
    expect(rowsToLooseValue(rows)).toEqual(value);
  });
});

describe("parseCodes and newRow", () => {
  it("splits on commas and spaces", () => {
    expect(parseCodes(" BREAK,, LUNCH\tBRK ")).toEqual(["BREAK", "LUNCH", "BRK"]);
    expect(parseCodes("")).toEqual([]);
  });

  it("a new row copies the default row's values and gets its own id", () => {
    const a = newRow("sales", row({ startEastern: "07:00" }));
    const b = newRow("night");
    expect(a).toMatchObject({ team: "sales", startEastern: "07:00" });
    expect(b).toMatchObject({ team: "night", startEastern: "09:00", lateGraceMinutes: "10" });
    expect(a.id).not.toBe(b.id);
  });
});
