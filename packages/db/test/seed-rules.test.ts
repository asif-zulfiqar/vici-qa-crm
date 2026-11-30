import { describe, expect, it } from "vitest";
import { PERMISSION_KEYS, type PermissionKey } from "../src/permission-keys";
import {
  categoriesToSeed,
  DEFAULT_OUTCOME_CATEGORIES,
  DEFAULT_STATUS_MAPPINGS,
  DEFAULT_ROLES,
  mappingsToSeed,
  NON_CONTACT_CATEGORY_KEYS,
  rolePermissionsToAdd,
} from "../src/seed-rules";

const role = (key: string) => DEFAULT_ROLES.find((r) => r.key === key)!;
const rolesWith = (permission: PermissionKey) =>
  DEFAULT_ROLES.filter((r) => r.permissions.includes(permission)).map((r) => r.key);

describe("default roles", () => {
  it("give the masking and team permissions to the right roles", () => {
    expect(rolesWith("calls.view_pii")).toEqual(["admin", "qa"]);
    expect(rolesWith("data.all_teams")).toEqual(["admin", "sales_manager", "hr", "qa"]);
  });

  it("give admin every permission and pending none", () => {
    expect([...role("admin").permissions].sort()).toEqual([...PERMISSION_KEYS].sort());
    expect(role("pending").permissions).toEqual([]);
  });
});

describe("rolePermissionsToAdd", () => {
  it("gives a new role all its default permissions", () => {
    expect(rolePermissionsToAdd(role("qa"), true, new Set())).toEqual(role("qa").permissions);
  });

  it("gives an existing role only the permissions that are new in the database", () => {
    expect(rolePermissionsToAdd(role("qa"), false, new Set(["calls.view_pii", "data.all_teams"]))).toEqual([
      "calls.view_pii",
      "data.all_teams",
    ]);
    expect(rolePermissionsToAdd(role("team_lead"), false, new Set(["calls.view_pii", "data.all_teams"]))).toEqual([]);
  });

  it("never puts back a permission an admin removed", () => {
    // First seed run after the upgrade: the permission is new, so qa gets it.
    expect(rolePermissionsToAdd(role("qa"), false, new Set(["calls.view_pii"]))).toEqual(["calls.view_pii"]);
    // The admin removes it from qa. On the next seed run it already exists, so it is not new.
    expect(rolePermissionsToAdd(role("qa"), false, new Set())).toEqual([]);
  });
});

describe("default outcome categories and mappings", () => {
  const ids = new Map(DEFAULT_OUTCOME_CATEGORIES.map((c, i) => [c.key, i + 1]));
  const statuses = new Set(["SALE", "CALLBK", "NI", "N", "A", "DAIR", "GVM"]);

  it("are added only to an empty table", () => {
    expect(categoriesToSeed(0).map((c) => c.key)).toEqual([
      "appointment_set",
      "callback",
      "potential",
      "email_or_number_collected",
      "not_interested",
      "no_answer",
      "voicemail",
      "ringing",
      "dead_call",
    ]);
    expect(categoriesToSeed(1)).toEqual([]);
  });

  it("only appointment_set counts as success; the non-contact keys all exist", () => {
    expect(DEFAULT_OUTCOME_CATEGORIES.filter((c) => c.isSuccess).map((c) => c.key)).toEqual(["appointment_set"]);
    for (const key of NON_CONTACT_CATEGORY_KEYS) expect(ids.has(key), key).toBe(true);
    for (const m of DEFAULT_STATUS_MAPPINGS) expect(ids.has(m.categoryKey), m.categoryKey).toBe(true);
    for (const c of DEFAULT_OUTCOME_CATEGORIES) {
      expect(c.key).toMatch(/^[a-z][a-z0-9_]{1,39}$/); // the api's rule for category keys
      expect(c.color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("maps the six statuses for every campaign", () => {
    expect(mappingsToSeed(statuses, ids, new Set())).toEqual([
      { status: "SALE", campaignId: "*", outcomeCategoryId: 1 },
      { status: "CALLBK", campaignId: "*", outcomeCategoryId: 2 },
      { status: "NI", campaignId: "*", outcomeCategoryId: 5 },
      { status: "N", campaignId: "*", outcomeCategoryId: 6 },
      { status: "A", campaignId: "*", outcomeCategoryId: 7 },
      { status: "DAIR", campaignId: "*", outcomeCategoryId: 9 },
    ]);
  });

  it("never overwrites a mapping, and skips unknown statuses and categories", () => {
    const own = new Map([["appointment_set", 50]]); // an admin's own list with only this key
    expect(mappingsToSeed(statuses, own, new Set(["SALE"]))).toEqual([]);
    expect(mappingsToSeed(new Set(["N"]), ids, new Set())).toEqual([{ status: "N", campaignId: "*", outcomeCategoryId: 6 }]);
  });
});
