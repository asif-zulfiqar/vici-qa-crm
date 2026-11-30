// The settings registry: defaults, the hr.shifts rules and reading stored values.
import { describe, expect, it } from "vitest";
import { isSettingKey, parseSetting, SETTING_KEYS, SETTINGS, settingValue, shiftForTeam } from "../src/settings";

const shift = { startEastern: "09:00", lateGraceMinutes: 10, allowedBreakMinutes: 60, breakPauseCodes: ["BREAK", "LUNCH"] };

/** The messages of a failed parse, as "path: message". */
function problems(key: Parameters<typeof parseSetting>[0], value: unknown): string[] {
  const result = parseSetting(key, value);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
}

describe("settings registry", () => {
  it("has the keys of Tasks 04 and 05, and every default passes its own schema", () => {
    expect(SETTING_KEYS).toEqual([
      "hr.shifts",
      "qa.min_call_length_sec",
      "alerts.pause_max_minutes",
      "alerts.wait_max_minutes",
      "alerts.dispo_max_minutes",
    ]);
    for (const key of SETTING_KEYS) {
      expect(parseSetting(key, SETTINGS[key].defaultValue).success, key).toBe(true);
      expect(SETTINGS[key].description.length, key).toBeGreaterThan(10);
    }
  });

  it("knows only its own keys (not inherited names)", () => {
    expect(isSettingKey("hr.shifts")).toBe(true);
    expect(isSettingKey("hr.shift_start_eastern")).toBe(false); // replaced on 26 Nov
    expect(isSettingKey("toString")).toBe(false);
    expect(isSettingKey("__proto__")).toBe(false);
  });
});

describe("hr.shifts", () => {
  it("accepts a map of teams with a * entry", () => {
    expect(problems("hr.shifts", { "*": shift, agents: { ...shift, startEastern: "08:30" } })).toEqual([]);
  });

  it('refuses a map without "*"', () => {
    expect(problems("hr.shifts", { agents: shift })).toEqual([
      ': must have a "*" entry: the shift of every team not listed',
    ]);
    expect(problems("hr.shifts", {})).toHaveLength(1);
  });

  it("checks every field of a shift", () => {
    const bad = (change: Record<string, unknown>) => problems("hr.shifts", { "*": { ...shift, ...change } });
    expect(bad({ startEastern: "9:00" })).toEqual(["*.startEastern: must be HH:MM (24 hours, US Eastern)"]);
    expect(bad({ startEastern: "24:00" })).toHaveLength(1);
    expect(bad({ lateGraceMinutes: 121 })).toHaveLength(1);
    expect(bad({ lateGraceMinutes: 10.5 })).toHaveLength(1);
    expect(bad({ allowedBreakMinutes: -1 })).toHaveLength(1);
    expect(bad({ allowedBreakMinutes: 481 })).toHaveLength(1);
    expect(bad({ breakPauseCodes: ["BREAK", "has space"] })).toEqual(["*.breakPauseCodes.1: is not a pause code"]);
    expect(bad({ extra: true })).toHaveLength(1);
    expect(problems("hr.shifts", { "*": { startEastern: "09:00" } }).length).toBeGreaterThan(0);
  });

  it("refuses odd team names and more than 200 teams", () => {
    expect(problems("hr.shifts", { "*": shift, "has space": shift })).toHaveLength(1);
    const many = Object.fromEntries([["*", shift], ...Array.from({ length: 200 }, (_, i) => [`team${i}`, shift])]);
    expect(problems("hr.shifts", many)).toEqual([": at most 200 teams"]);
  });

  it('drops a "__proto__" key (as JSON.parse makes it) without touching any prototype', () => {
    const input = JSON.parse(`{"*": ${JSON.stringify(shift)}, "__proto__": {"polluted": true}}`);
    const result = parseSetting("hr.shifts", input);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(Object.keys(result.value)).toEqual(["*"]);
    expect(Object.getPrototypeOf(result.value)).toBe(Object.prototype);
    expect((result.value as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("shiftForTeam: the team's own entry, else *", () => {
    const shifts = { "*": shift, agents: { ...shift, startEastern: "08:30" } };
    expect(shiftForTeam(shifts, "agents").startEastern).toBe("08:30");
    expect(shiftForTeam(shifts, "other").startEastern).toBe("09:00");
    expect(shiftForTeam(shifts, null).startEastern).toBe("09:00");
    expect(shiftForTeam(shifts, "constructor").startEastern).toBe("09:00");
  });
});

describe("qa.min_call_length_sec", () => {
  it("is a whole number 0-3600", () => {
    expect(problems("qa.min_call_length_sec", 0)).toEqual([]);
    expect(problems("qa.min_call_length_sec", 3600)).toEqual([]);
    for (const bad of [-1, 3601, 1.5, "60", null]) {
      expect(problems("qa.min_call_length_sec", bad), String(bad)).toHaveLength(1);
    }
  });
});

describe("settingValue", () => {
  it("gives the default when nothing is stored", () => {
    expect(settingValue("qa.min_call_length_sec", undefined)).toEqual({ value: 60, isDefault: true, storedIsInvalid: false });
  });

  it("gives the stored value when it is valid", () => {
    expect(settingValue("qa.min_call_length_sec", 90)).toEqual({ value: 90, isDefault: false, storedIsInvalid: false });
  });

  it("falls back to the default when the stored value no longer fits", () => {
    expect(settingValue("hr.shifts", { agents: shift })).toEqual({
      value: SETTINGS["hr.shifts"].defaultValue,
      isDefault: true,
      storedIsInvalid: true,
    });
  });

  it("hands out a copy: changing it does not change the registry default", () => {
    const { value } = settingValue("hr.shifts", undefined);
    value["*"]!.lateGraceMinutes = 99;
    expect(SETTINGS["hr.shifts"].defaultValue["*"].lateGraceMinutes).toBe(10);
  });
});

describe("alerts.*", () => {
  it("are whole minutes within their limits", () => {
    expect(problems("alerts.pause_max_minutes", 15)).toEqual([]);
    expect(problems("alerts.pause_max_minutes", 0)).toHaveLength(1);
    expect(problems("alerts.wait_max_minutes", 241)).toHaveLength(1);
    expect(problems("alerts.dispo_max_minutes", 60)).toEqual([]);
    expect(problems("alerts.dispo_max_minutes", 61)).toHaveLength(1);
    expect(problems("alerts.dispo_max_minutes", 1.5)).toHaveLength(1);
    expect(settingValue("alerts.dispo_max_minutes", undefined).value).toBe(2);
  });
});
