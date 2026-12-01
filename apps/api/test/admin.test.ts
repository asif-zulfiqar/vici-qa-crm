// Admin routes over HTTP: users and overrides (with lock-out protection), outcome categories,
// statuses and mappings, settings. Every write must leave exactly one audit row, and a
// refused write none.
import { describe, expect, it } from "vitest";
import type { AdminStore } from "../src/services/admin-store";
import { emptyData } from "./fake-store";
import { ids, testApp, tokenFor } from "./fakes";
import { serve } from "./http";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** The audit write fails: the change written before it in the same transaction must be undone. */
const failingAudit = (store: AdminStore): AdminStore => ({
  read: store.read,
  write: (fn) =>
    store.write((db) =>
      fn({
        ...db,
        audit: async () => {
          throw new Error("audit table not reachable");
        },
      }),
    ),
});

async function setup(options: { failingAudit?: boolean } = {}) {
  const app = testApp({}, emptyData(), options.failingAudit ? { wrapAdmin: failingAudit } : {});
  const { tables } = app;
  // Outcome data: three statuses, one campaign, some calls.
  tables.statuses.set("SALE", { name: "Sale Made", firstSeenAt: new Date("2026-11-19T15:00:00Z") });
  tables.statuses.set("NI", { name: "Not Interested", firstSeenAt: new Date("2026-11-19T15:00:00Z") });
  tables.statuses.set("GVM", { name: null, firstSeenAt: new Date("2026-11-20T15:00:00Z") });
  tables.campaigns.add("MAIN");
  tables.callCounts.set("SALE", 3).set("NI", 7);
  const call = await serve(app.app);
  return { ...app, call, send: sender(call) };
}

function sender(call: Awaited<ReturnType<typeof serve>>) {
  return async (method: Method, path: string, body?: unknown, userId = ids.admin) => {
    const res = await call(`/api${path}`, {
      method,
      token: tokenFor(userId),
      ...(body !== undefined
        ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
        : {}),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}

describe("admin permissions", () => {
  it("every admin route needs its permission (403 without it)", async () => {
    const { routes, send } = await setup();
    const adminRoutes = routes.filter((r) => r.path.startsWith("/admin/"));
    expect(adminRoutes).toHaveLength(16); // incl. POST /admin/users
    for (const route of adminRoutes) {
      const path = route.path.replace(/:[A-Za-z]+/g, "x");
      const method = route.method.toUpperCase() as Method;
      const res = await send(method, path, method === "GET" ? undefined : {}, ids.manager);
      expect(res.status, `${route.method} ${route.path}`).toBe(403);
    }
  });
});

describe("admin: users", () => {
  it("lists users by email with their effective permissions", async () => {
    const { send, tables } = await setup();
    tables.overrides.set(ids.agent, new Map([["calls.view", true]]));
    const { status, body } = await send("GET", "/admin/users");
    expect(status).toBe(200);
    expect(body.items.map((u: { email: string }) => u.email)).toEqual([
      "0001@example.test",
      "0002@example.test",
      "0004@example.test",
      "0005@example.test",
      "0006@example.test",
      "0007@example.test",
    ]);
    const agent = body.items.find((u: { id: string }) => u.id === ids.agent);
    expect(agent).toEqual({
      id: ids.agent,
      email: "0002@example.test",
      fullName: null,
      role: { key: "agent", name: "Agent" },
      vicidialUser: "1004",
      team: null,
      active: true,
      mustChangePassword: false,
      createdAt: "2026-11-20T12:00:00.000Z",
      overrides: [{ permissionKey: "calls.view", granted: true, createdAt: "2026-11-20T12:00:00.000Z", createdBy: null }],
      permissions: ["agents.view_own", "calls.view"],
    });
    // An inactive user has no permissions at all.
    expect(body.items.find((u: { id: string }) => u.id === ids.inactive).permissions).toEqual([]);
  });

  it("changes role and team, writes one audit row, and works on the user's next request", async () => {
    const { send, tables } = await setup();
    expect((await send("GET", "/live-floor", undefined, ids.agent)).status).toBe(403);

    const res = await send("PATCH", `/admin/users/${ids.agent}`, { roleKey: "team_lead", team: "alpha", fullName: "  Agent One " });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ role: { key: "team_lead", name: "Team lead" }, team: "alpha", fullName: "Agent One" });
    expect(tables.audit).toEqual([
      {
        actorId: ids.admin,
        action: "user.update",
        entity: "profile",
        entityId: ids.agent,
        before: { roleKey: "agent", fullName: null, team: null },
        after: { roleKey: "team_lead", fullName: "Agent One", team: "alpha" },
      },
    ]);
    expect((await send("GET", "/live-floor", undefined, ids.agent)).status).toBe(200);
  });

  it("writes nothing when nothing changes", async () => {
    const { send, tables } = await setup();
    const res = await send("PATCH", `/admin/users/${ids.agent}`, { roleKey: "agent", vicidialUser: "1004" });
    expect(res.status).toBe(200);
    expect(tables.audit).toEqual([]);
  });

  it("clears a field with null", async () => {
    const { send } = await setup();
    const res = await send("PATCH", `/admin/users/${ids.agent}`, { vicidialUser: null });
    expect(res.body.vicidialUser).toBeNull();
  });

  it("refuses bad input with 400 and an unknown user with 404, writing nothing", async () => {
    const { send, tables } = await setup();
    const cases: [string, unknown, number, string?][] = [
      [ids.agent, { roleKey: "boss" }, 400, "body.roleKey"],
      [ids.agent, { roleKey: "Not A Key" }, 400, "body.roleKey"],
      [ids.agent, {}, 400, "body"],
      [ids.agent, { email: "x@example.test" }, 400, "body"],
      [ids.agent, { fullName: "   " }, 400, "body.fullName"],
      [ids.agent, { active: "no" }, 400, "body.active"],
      ["not-a-uuid", { team: "alpha" }, 400, "params.id"],
      [ids.newbie, { team: "alpha" }, 404],
    ];
    for (const [id, body, status, path] of cases) {
      const res = await send("PATCH", `/admin/users/${id}`, body);
      expect(res.status, JSON.stringify(body)).toBe(status);
      if (path) expect(res.body.error.issues.map((i: { path: string }) => i.path), JSON.stringify(body)).toContain(path);
    }
    expect(tables.audit).toEqual([]);
  });

  it("answers 400 when the body is missing or not JSON", async () => {
    const { call } = await setup();
    const res = await call(`/api/admin/users/${ids.agent}`, { method: "PATCH", token: tokenFor(ids.admin) });
    expect(res.status).toBe(400);
  });
});

describe("admin: lock-out protection (409)", () => {
  it("an admin cannot deactivate their own account", async () => {
    const { send, tables } = await setup();
    const res = await send("PATCH", `/admin/users/${ids.admin}`, { active: false });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: { code: "conflict", message: "you cannot deactivate your own account" } });
    expect(tables.profiles.get(ids.admin)!.active).toBe(true);
    expect(tables.audit).toEqual([]);
  });

  it("an admin cannot take users.manage away from themselves: role change, override or reset", async () => {
    const { send, tables } = await setup();
    const message = "you cannot take users.manage away from yourself";
    expect((await send("PATCH", `/admin/users/${ids.admin}`, { roleKey: "manager" })).body.error.message).toBe(message);
    expect((await send("PUT", `/admin/users/${ids.admin}/overrides/users.manage`, { granted: false })).status).toBe(409);

    // The manager gets users.manage only from an override; removing that override is the same.
    tables.overrides.set(ids.manager, new Map([["users.manage", true]]));
    const reset = await send("DELETE", `/admin/users/${ids.manager}/overrides/users.manage`, undefined, ids.manager);
    expect(reset.status).toBe(409);
    expect(reset.body.error.message).toBe(message);

    expect(tables.profiles.get(ids.admin)!.roleKey).toBe("admin");
    expect(tables.overrides.get(ids.admin)).toBeUndefined();
    expect(tables.audit).toEqual([]);
  });

  it("two admins taking users.manage from each other at once: one wins, one gets 403, one admin is left", async () => {
    const { send, addProfile, tables } = await setup();
    addProfile({ id: ids.admin2, roleKey: "admin" });
    const [a, b] = await Promise.all([
      send("PATCH", `/admin/users/${ids.admin2}`, { roleKey: "agent" }, ids.admin),
      send("PATCH", `/admin/users/${ids.admin}`, { roleKey: "agent" }, ids.admin2),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 403]);
    const admins = [...tables.profiles.values()].filter((p) => p.roleKey === "admin" && p.active);
    expect(admins).toHaveLength(1);
    expect(tables.audit).toHaveLength(1);
  });

  it("an admin can still demote or deactivate another admin", async () => {
    const { send, addProfile } = await setup();
    addProfile({ id: ids.admin2, roleKey: "admin" });
    expect((await send("PATCH", `/admin/users/${ids.admin2}`, { active: false })).status).toBe(200);
    expect((await send("PATCH", `/admin/users/${ids.admin2}`, { active: true, roleKey: "agent" })).status).toBe(200);
  });

  it("rolls the change back when its audit row cannot be written (500)", async () => {
    const { send, tables } = await setup({ failingAudit: true });
    const res = await send("PATCH", `/admin/users/${ids.agent}`, { team: "alpha" });
    expect(res.status).toBe(500);
    expect(tables.profiles.get(ids.agent)!.team).toBeNull();
  });
});

describe("admin: permission overrides", () => {
  it("removing calls.view from yourself gives 403 on your next /api/calls; DELETE puts it back", async () => {
    const { send, tables } = await setup();
    const calls = () => send("GET", "/calls?from=2026-11-25");
    expect((await calls()).status).toBe(200);

    const removed = await send("PUT", `/admin/users/${ids.admin}/overrides/calls.view`, { granted: false });
    expect(removed.status).toBe(200);
    expect(removed.body.permissions).not.toContain("calls.view");
    expect(removed.body.overrides).toEqual([
      { permissionKey: "calls.view", granted: false, createdAt: expect.any(String), createdBy: ids.admin },
    ]);
    expect((await calls()).status).toBe(403);

    const reset = await send("DELETE", `/admin/users/${ids.admin}/overrides/calls.view`);
    expect(reset.status).toBe(200);
    expect(reset.body.overrides).toEqual([]);
    expect((await calls()).status).toBe(200);

    expect(tables.audit.map((a) => [a.action, a.before, a.after])).toEqual([
      ["user.override.set", { permissionKey: "calls.view", granted: null }, { permissionKey: "calls.view", granted: false }],
      ["user.override.remove", { permissionKey: "calls.view", granted: false }, { permissionKey: "calls.view", granted: null }],
    ]);
  });

  it("grants a permission the role does not have", async () => {
    const { send } = await setup();
    const res = await send("PUT", `/admin/users/${ids.agent}/overrides/calls.listen`, { granted: true });
    expect(res.body.permissions).toEqual(["agents.view_own", "calls.listen"]);
  });

  it("the same override twice or removing a missing one writes one row / no row", async () => {
    const { send, tables } = await setup();
    await send("PUT", `/admin/users/${ids.agent}/overrides/calls.listen`, { granted: true });
    await send("PUT", `/admin/users/${ids.agent}/overrides/calls.listen`, { granted: true });
    expect((await send("DELETE", `/admin/users/${ids.agent}/overrides/calls.view`)).status).toBe(200);
    expect(tables.audit).toHaveLength(1);
  });

  it("refuses an unknown permission (404), a bad key or body (400)", async () => {
    const { send, tables } = await setup();
    expect((await send("PUT", `/admin/users/${ids.agent}/overrides/calls.fly`, { granted: true })).status).toBe(404);
    expect((await send("PUT", `/admin/users/${ids.agent}/overrides/x`, { granted: true })).status).toBe(400);
    expect((await send("PUT", `/admin/users/${ids.agent}/overrides/calls.view`, { granted: "yes" })).status).toBe(400);
    expect((await send("PUT", `/admin/users/${ids.agent}/overrides/calls.view`, {})).status).toBe(400);
    expect((await send("PUT", `/admin/users/${ids.newbie}/overrides/calls.view`, { granted: true })).status).toBe(404);
    expect(tables.audit).toEqual([]);
  });
});

describe("admin: roles and permissions", () => {
  it("lists roles by name with their permissions and user count", async () => {
    const { send } = await setup();
    const { body } = await send("GET", "/admin/roles");
    expect(body.items.map((r: { key: string }) => r.key)).toEqual(["admin", "agent", "manager", "team_lead", "pending"]);
    expect(body.items[0]).toEqual({
      key: "admin",
      name: "Admin",
      description: null,
      isSystem: true,
      permissions: ["calls.view", "outcomes.manage", "settings.manage", "sync.view", "users.manage"],
      userCount: 2,
    });
  });

  it("lists every permission by key", async () => {
    const { send } = await setup();
    const { body } = await send("GET", "/admin/permissions");
    expect(body.items).toHaveLength(20);
    expect(body.items[0]).toEqual({ key: "agents.view", description: "See stats of all agents" });
  });
});

describe("admin: outcome categories", () => {
  const appointment = { key: "appointment_set", name: "Appointment set", color: "#22c55e", isSuccess: true, sortOrder: 1 };

  it("creates a category (201) with defaults and an audit row", async () => {
    const { send, tables } = await setup();
    const res = await send("POST", "/admin/outcome-categories", { key: "callback", name: "Callback" });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(Number),
      key: "callback",
      name: "Callback",
      color: null,
      isSuccess: false,
      sortOrder: 0,
      active: true,
      mappingCount: 0,
    });
    expect(tables.audit).toEqual([
      {
        actorId: ids.admin,
        action: "outcome_category.create",
        entity: "outcome_category",
        entityId: String(res.body.id),
        before: null,
        after: { key: "callback", name: "Callback", color: null, isSuccess: false, sortOrder: 0 },
      },
    ]);
  });

  it("refuses a used key (409) and bad fields (400)", async () => {
    const { send, tables } = await setup();
    expect((await send("POST", "/admin/outcome-categories", appointment)).status).toBe(201);
    expect((await send("POST", "/admin/outcome-categories", appointment)).status).toBe(409);
    for (const bad of [
      { ...appointment, key: "Has Space" },
      { ...appointment, key: "x" },
      { ...appointment, color: "green" },
      { ...appointment, sortOrder: -1 },
      { ...appointment, name: "" },
      { ...appointment, extra: 1 },
    ]) {
      expect((await send("POST", "/admin/outcome-categories", bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(tables.audit).toHaveLength(1);
  });

  it("changes a category, but never its key", async () => {
    const { send, tables } = await setup();
    const { body: created } = await send("POST", "/admin/outcome-categories", appointment);
    const res = await send("PATCH", `/admin/outcome-categories/${created.id}`, { name: "Appointment booked", color: null });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ key: "appointment_set", name: "Appointment booked", color: null });
    expect(tables.audit[1]).toMatchObject({
      action: "outcome_category.update",
      before: { name: "Appointment set", color: "#22c55e" },
      after: { name: "Appointment booked", color: null },
    });

    const keyChange = await send("PATCH", `/admin/outcome-categories/${created.id}`, { key: "other" });
    expect(keyChange.status).toBe(400);
    expect(keyChange.body.error.issues).toEqual([
      { path: "body.key", message: "cannot change after the category is created" },
    ]);
    expect((await send("PATCH", `/admin/outcome-categories/${created.id}`, {})).status).toBe(400);
    expect((await send("PATCH", "/admin/outcome-categories/999", { name: "X" })).status).toBe(404);
    for (const id of ["abc", "1e3", "0", "-1"]) {
      expect((await send("PATCH", `/admin/outcome-categories/${id}`, { name: "X" })).status, id).toBe(400);
    }
  });

  it("deactivates a category only once no mapping uses it", async () => {
    const { send } = await setup();
    const { body: category } = await send("POST", "/admin/outcome-categories", appointment);
    const { body: mapping } = await send("PUT", "/admin/status-mappings", { status: "SALE", outcomeCategoryId: category.id });

    const refused = await send("PATCH", `/admin/outcome-categories/${category.id}`, { active: false });
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toContain("used by 1 status mapping");

    expect((await send("DELETE", `/admin/status-mappings/${mapping.id}`)).status).toBe(204);
    const done = await send("PATCH", `/admin/outcome-categories/${category.id}`, { active: false });
    expect(done.status).toBe(200);
    expect(done.body.active).toBe(false);
  });

  it("lists categories by sort order, then name, with their mapping count", async () => {
    const { send } = await setup();
    await send("POST", "/admin/outcome-categories", { key: "zeta", name: "Zeta", sortOrder: 1 });
    await send("POST", "/admin/outcome-categories", { key: "beta", name: "Beta", sortOrder: 2 });
    await send("POST", "/admin/outcome-categories", { key: "alpha", name: "Alpha", sortOrder: 2 });
    const { body } = await send("GET", "/admin/outcome-categories");
    expect(body.items.map((c: { key: string }) => c.key)).toEqual(["zeta", "alpha", "beta"]);
  });
});

describe("admin: statuses and mappings", () => {
  async function withCategories() {
    const ctx = await setup();
    const success = (await ctx.send("POST", "/admin/outcome-categories", { key: "success", name: "Success", isSuccess: true })).body;
    const other = (await ctx.send("POST", "/admin/outcome-categories", { key: "other", name: "Other" })).body;
    ctx.tables.audit.length = 0;
    return { ...ctx, success, other };
  }

  it("lists statuses with their call count and mappings", async () => {
    const { send, success } = await withCategories();
    await send("PUT", "/admin/status-mappings", { status: "SALE", campaignId: "MAIN", outcomeCategoryId: success.id });
    await send("PUT", "/admin/status-mappings", { status: "SALE", outcomeCategoryId: success.id });
    const { status, body } = await send("GET", "/admin/statuses");
    expect(status).toBe(200);
    expect(body.items.map((s: { status: string }) => s.status)).toEqual(["GVM", "NI", "SALE"]);
    expect(body.items[2]).toEqual({
      status: "SALE",
      name: "Sale Made",
      firstSeenAt: "2026-11-19T15:00:00.000Z",
      callCount: 3,
      mappings: [
        { id: expect.any(Number), status: "SALE", campaignId: "*", category: { id: success.id, key: "success", name: "Success" } },
        { id: expect.any(Number), status: "SALE", campaignId: "MAIN", category: { id: success.id, key: "success", name: "Success" } },
      ],
    });
    expect(body.items[0]).toMatchObject({ status: "GVM", name: null, callCount: 0, mappings: [] });
  });

  it("renames a status (null clears the name), 404 for an unknown one", async () => {
    const { send, tables } = await withCategories();
    const res = await send("PATCH", "/admin/statuses/GVM", { name: "Gatekeeper Voicemail" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "GVM", name: "Gatekeeper Voicemail", callCount: 0 });
    expect((await send("PATCH", "/admin/statuses/GVM", { name: null })).body.name).toBeNull();
    expect(tables.audit.map((a) => a.after)).toEqual([{ name: "Gatekeeper Voicemail" }, { name: null }]);
    expect((await send("PATCH", "/admin/statuses/NOPE", { name: "X" })).status).toBe(404);
    expect((await send("PATCH", "/admin/statuses/has%20space", { name: "X" })).status).toBe(400);
    expect((await send("PATCH", "/admin/statuses/GVM", {})).status).toBe(400);
  });

  it("a mapping is an upsert: twice gives one row and one audit row; a change is audited with before", async () => {
    const { send, tables, success, other } = await withCategories();
    const first = await send("PUT", "/admin/status-mappings", { status: "SALE", outcomeCategoryId: success.id });
    const again = await send("PUT", "/admin/status-mappings", { status: "SALE", campaignId: "*", outcomeCategoryId: success.id });
    expect(first.status).toBe(200);
    expect(first.body).toEqual({
      id: expect.any(Number),
      status: "SALE",
      campaignId: "*",
      category: { id: success.id, key: "success", name: "Success" },
    });
    expect(again.body.id).toBe(first.body.id);
    expect(tables.mappings).toHaveLength(1);

    const changed = await send("PUT", "/admin/status-mappings", { status: "SALE", outcomeCategoryId: other.id });
    expect(changed.body).toMatchObject({ id: first.body.id, category: { key: "other" } });
    expect(tables.audit.map((a) => [a.action, a.before, a.after])).toEqual([
      [
        "status_mapping.set",
        { status: "SALE", campaignId: "*", outcomeCategoryId: null },
        { status: "SALE", campaignId: "*", outcomeCategoryId: success.id },
      ],
      [
        "status_mapping.set",
        { status: "SALE", campaignId: "*", outcomeCategoryId: success.id },
        { status: "SALE", campaignId: "*", outcomeCategoryId: other.id },
      ],
    ]);
  });

  it("refuses an unknown status, campaign or category and an inactive category (400)", async () => {
    const { send, tables, success, other } = await withCategories();
    await send("PATCH", `/admin/outcome-categories/${other.id}`, { active: false });
    tables.audit.length = 0;
    const issues = async (body: unknown) => {
      const res = await send("PUT", "/admin/status-mappings", body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      return res.body.error.issues;
    };
    expect(await issues({ status: "NOPE", campaignId: "OTHER", outcomeCategoryId: 999 })).toEqual([
      { path: "body.status", message: "is not a known VICIdial status" },
      { path: "body.campaignId", message: "is not a known campaign" },
      { path: "body.outcomeCategoryId", message: "is not a category" },
    ]);
    expect(await issues({ status: "SALE", outcomeCategoryId: other.id })).toEqual([
      { path: "body.outcomeCategoryId", message: "is not active" },
    ]);
    expect((await issues({ status: "SALE", outcomeCategoryId: success.id, campaignId: "a b" }))[0].path).toBe("body.campaignId");
    expect((await issues({ status: "SALE", outcomeCategoryId: "1" }))[0].path).toBe("body.outcomeCategoryId");
    expect(tables.mappings).toEqual([]);
    expect(tables.audit).toEqual([]);
  });

  it("deletes a mapping (204, audited); deleting it again gives 404", async () => {
    const { send, tables, success } = await withCategories();
    const { body: mapping } = await send("PUT", "/admin/status-mappings", { status: "NI", campaignId: "MAIN", outcomeCategoryId: success.id });
    const res = await send("DELETE", `/admin/status-mappings/${mapping.id}`);
    expect(res).toEqual({ status: 204, body: null });
    expect(tables.audit[1]).toMatchObject({
      action: "status_mapping.delete",
      entityId: String(mapping.id),
      before: { status: "NI", campaignId: "MAIN", outcomeCategoryId: success.id },
      after: null,
    });
    expect((await send("DELETE", `/admin/status-mappings/${mapping.id}`)).status).toBe(404);
  });
});

describe("admin: settings", () => {
  const shifts = {
    "*": { startEastern: "09:00", lateGraceMinutes: 10, allowedBreakMinutes: 60, breakPauseCodes: ["BREAK"] },
    agents: { startEastern: "08:30", lateGraceMinutes: 5, allowedBreakMinutes: 45, breakPauseCodes: ["BREAK", "LUNCH"] },
  };

  it("lists every registry key with its default", async () => {
    const { send } = await setup();
    const { status, body } = await send("GET", "/admin/settings");
    expect(status).toBe(200);
    expect(body.items).toEqual([
      {
        key: "hr.shifts",
        description: expect.any(String),
        value: { "*": { startEastern: "09:00", lateGraceMinutes: 10, allowedBreakMinutes: 60, breakPauseCodes: [] } },
        defaultValue: { "*": { startEastern: "09:00", lateGraceMinutes: 10, allowedBreakMinutes: 60, breakPauseCodes: [] } },
        isDefault: true,
        updatedAt: null,
        updatedBy: null,
      },
      {
        key: "qa.min_call_length_sec",
        description: expect.any(String),
        value: 60,
        defaultValue: 60,
        isDefault: true,
        updatedAt: null,
        updatedBy: null,
      },
      ...[
        ["alerts.pause_max_minutes", 15],
        ["alerts.wait_max_minutes", 10],
        ["alerts.dispo_max_minutes", 2],
      ].map(([key, value]) => ({
        key,
        description: expect.any(String),
        value,
        defaultValue: value,
        isDefault: true,
        updatedAt: null,
        updatedBy: null,
      })),
    ]);
  });

  it("saves a valid value with an audit row; the same value again writes nothing", async () => {
    const { send, tables } = await setup();
    const res = await send("PUT", "/admin/settings/hr.shifts", { value: shifts });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ key: "hr.shifts", value: shifts, isDefault: false, updatedBy: ids.admin });
    expect(res.body.updatedAt).toEqual(expect.any(String));
    await send("PUT", "/admin/settings/hr.shifts", { value: structuredClone(shifts) });
    expect(tables.audit).toEqual([
      { actorId: ids.admin, action: "setting.update", entity: "setting", entityId: "hr.shifts", before: null, after: shifts },
    ]);
    const list = await send("GET", "/admin/settings");
    expect(list.body.items[0].value).toEqual(shifts);
  });

  it('refuses hr.shifts without "*" and other bad values (400 with the problem\'s path)', async () => {
    const { send, tables } = await setup();
    const noDefault = await send("PUT", "/admin/settings/hr.shifts", { value: { agents: shifts.agents } });
    expect(noDefault.status).toBe(400);
    expect(noDefault.body.error.issues).toEqual([
      { path: "body.value", message: 'must have a "*" entry: the shift of every team not listed' },
    ]);
    const badTime = await send("PUT", "/admin/settings/hr.shifts", {
      value: { "*": { ...shifts["*"], startEastern: "25:00" } },
    });
    expect(badTime.body.error.issues).toEqual([
      { path: "body.value.*.startEastern", message: "must be HH:MM (24 hours, US Eastern)" },
    ]);
    expect((await send("PUT", "/admin/settings/qa.min_call_length_sec", { value: 4000 })).status).toBe(400);
    expect((await send("PUT", "/admin/settings/qa.min_call_length_sec", {})).status).toBe(400);
    expect((await send("PUT", "/admin/settings/qa.min_call_length_sec", { value: 90, extra: 1 })).status).toBe(400);
    expect(tables.settings.size).toBe(0);
    expect(tables.audit).toEqual([]);
  });

  it("answers 404 for a key that is not in the registry", async () => {
    const { send } = await setup();
    for (const key of ["nope", "hr.shift_start_eastern", "toString", "__proto__"]) {
      expect((await send("PUT", `/admin/settings/${key}`, { value: 1 })).status, key).toBe(404);
    }
  });

  it("shows the default when a stored value no longer fits the schema", async () => {
    const { send, tables } = await setup();
    tables.settings.set("qa.min_call_length_sec", {
      key: "qa.min_call_length_sec",
      value: "sixty",
      updatedAt: new Date(),
      updatedBy: ids.admin,
    });
    const { body } = await send("GET", "/admin/settings");
    expect(body.items[1]).toMatchObject({ value: 60, isDefault: true });
  });
});
