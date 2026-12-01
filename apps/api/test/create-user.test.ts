// Creating users (POST /api/admin/users), the forced password change, the temporary password
// and the Supabase Auth admin client. Fake Supabase: no request leaves the machine.
import { describe, expect, it, vi } from "vitest";
import { PASSWORD_ALPHABET, temporaryPassword } from "../src/lib/password";
import { AuthAdminError, AuthUserExists, createSupabaseAuthAdmin, errorCodeOf, type AuthAdmin } from "../src/services/auth-admin";
import { emptyData } from "./fake-store";
import { ids, testApp, tokenFor } from "./fakes";
import { serve } from "./http";

const NEW_ID = "00000000-0000-4000-8000-0000000000aa";
const SECRET = `sb_secret_${"x".repeat(32)}`;

describe("temporaryPassword", () => {
  it("20 characters from the alphabet, with a lower, an upper, a digit and a symbol", () => {
    for (let i = 0; i < 200; i++) {
      const password = temporaryPassword();
      expect(password).toHaveLength(20);
      expect([...password].every((c) => PASSWORD_ALPHABET.includes(c))).toBe(true);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[2-9]/);
      expect(password).toMatch(/[!@#$%^&*\-_=+?]/);
      expect(password).not.toMatch(/[0O1lI]/); // look-alikes left out
    }
  });

  it("differs every time; refuses fewer than 4 characters", () => {
    expect(new Set(Array.from({ length: 200 }, () => temporaryPassword())).size).toBe(200);
    expect(() => temporaryPassword(undefined, 3)).toThrow();
  });
});

describe("Supabase Auth admin client", () => {
  function fake(answer: () => Response | Promise<Response>) {
    const sent: { url: string; init: RequestInit }[] = [];
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url), init: init ?? {} });
      return answer();
    });
    return { fetch: fetchFn as unknown as typeof fetch, sent };
  }
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  it("creates a confirmed login: POST /auth/v1/admin/users with the key in the apikey header only", async () => {
    const f = fake(() => json(200, { id: NEW_ID.toUpperCase(), email: "new@example.test" }));
    const admin = createSupabaseAuthAdmin({ supabaseUrl: "https://project.example.test", secretKey: SECRET, fetch: f.fetch });
    expect(await admin.createUser({ email: "new@example.test", password: "Temp-Pass-123" })).toEqual({ id: NEW_ID });
    expect(f.sent[0]!.url).toBe("https://project.example.test/auth/v1/admin/users");
    expect(f.sent[0]!.init.method).toBe("POST");
    expect(f.sent[0]!.init.headers).toEqual({ apikey: SECRET, "Content-Type": "application/json" });
    expect(JSON.parse(String(f.sent[0]!.init.body))).toEqual({ email: "new@example.test", password: "Temp-Pass-123", email_confirm: true });
  });

  it("a legacy service_role key (a JWT) is also sent as Bearer", async () => {
    const f = fake(() => json(200, { id: NEW_ID }));
    const legacy = `eyJ${"a".repeat(40)}`;
    await createSupabaseAuthAdmin({ supabaseUrl: "https://p.example.test", secretKey: legacy, fetch: f.fetch }).createUser({ email: "a@example.test", password: "x" });
    expect(f.sent[0]!.init.headers).toMatchObject({ apikey: legacy, Authorization: `Bearer ${legacy}` });
  });

  it("an existing email -> AuthUserExists (by Supabase's error code)", async () => {
    for (const code of ["email_exists", "user_already_exists"]) {
      const admin = createSupabaseAuthAdmin({ supabaseUrl: "https://p.example.test", secretKey: SECRET, fetch: fake(() => json(422, { code: 422, error_code: code, msg: "exists" })).fetch });
      await expect(admin.createUser({ email: "a@example.test", password: "x" })).rejects.toBeInstanceOf(AuthUserExists);
    }
  });

  it("other failures: status and code only, never the key or the email", async () => {
    const cases: [() => Response | Promise<Response>, string][] = [
      [() => json(401, { error_code: "invalid_credentials", msg: `bad key ${SECRET}` }), "Supabase Auth answered 401 (invalid_credentials)"],
      [() => new Response("<html>oops</html>", { status: 500 }), "Supabase Auth answered 500"],
      [() => json(200, { nothing: true }), "Supabase Auth answered 200 (unexpected_answer)"],
      [
        () => {
          throw new TypeError("fetch failed");
        },
        "Supabase Auth answered nothing (network)",
      ],
    ];
    for (const [answer, message] of cases) {
      const admin = createSupabaseAuthAdmin({ supabaseUrl: "https://p.example.test", secretKey: SECRET, fetch: fake(answer).fetch });
      const error = await admin.createUser({ email: "secret.person@example.test", password: "x" }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AuthAdminError);
      expect((error as Error).message).toBe(message);
      expect((error as Error).message).not.toContain("sb_secret");
      expect((error as Error).message).not.toContain("secret.person");
    }
  });

  it("deletes a login; a missing one is fine", async () => {
    const f = fake(() => new Response(null, { status: 200 }));
    await createSupabaseAuthAdmin({ supabaseUrl: "https://p.example.test", secretKey: SECRET, fetch: f.fetch }).deleteUser(NEW_ID);
    expect([f.sent[0]!.url, f.sent[0]!.init.method]).toEqual([`https://p.example.test/auth/v1/admin/users/${NEW_ID}`, "DELETE"]);
    await expect(
      createSupabaseAuthAdmin({ supabaseUrl: "https://p.example.test", secretKey: SECRET, fetch: fake(() => json(404, {})).fetch }).deleteUser(NEW_ID),
    ).resolves.toBeUndefined();
    await expect(
      createSupabaseAuthAdmin({ supabaseUrl: "https://p.example.test", secretKey: SECRET, fetch: fake(() => json(500, {})).fetch }).deleteUser(NEW_ID),
    ).rejects.toBeInstanceOf(AuthAdminError);
  });

  it("errorCodeOf accepts only code-like text", () => {
    expect(errorCodeOf({ error_code: "email_exists" })).toBe("email_exists");
    expect(errorCodeOf({ code: 422, error_code: "weak_password" })).toBe("weak_password");
    expect(errorCodeOf({ error_code: "<script>" })).toBeNull();
    expect(errorCodeOf(null)).toBeNull();
  });
});

/** A fake Supabase Auth admin that records what it was asked. */
function fakeAuthAdmin(behaviour: { create?: () => Promise<{ id: string }>; delete?: () => Promise<void> } = {}) {
  const created: { email: string; password: string }[] = [];
  const deleted: string[] = [];
  const authAdmin: AuthAdmin = {
    async createUser(input) {
      created.push(input);
      return behaviour.create ? behaviour.create() : { id: NEW_ID };
    },
    async deleteUser(id) {
      deleted.push(id);
      if (behaviour.delete) await behaviour.delete();
    },
  };
  return { authAdmin, created, deleted };
}

async function setup(authAdmin: AuthAdmin | null, wrapAdmin?: Parameters<typeof testApp>[2]) {
  const app = testApp({ authAdmin }, emptyData(), wrapAdmin);
  const call = await serve(app.app);
  const send = async (method: string, path: string, body?: unknown, userId = ids.admin) => {
    const res = await call(`/api${path}`, {
      method,
      token: tokenFor(userId),
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    return { status: res.status, headers: res.headers, body: await res.json() };
  };
  return { ...app, send };
}

const NEW_USER = { email: " New.Agent@Example.test ", roleKey: "team_lead", fullName: "New Agent", team: "alpha", vicidialUser: "1009" };

describe("POST /api/admin/users", () => {
  it("creates the login and the profile, answers the temporary password once, writes an audit row", async () => {
    const supabase = fakeAuthAdmin();
    const { send, tables } = await setup(supabase.authAdmin);
    const res = await send("POST", "/admin/users", NEW_USER);
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.body.user).toMatchObject({
      id: NEW_ID,
      email: "new.agent@example.test",
      fullName: "New Agent",
      role: { key: "team_lead", name: "Team lead" },
      team: "alpha",
      vicidialUser: "1009",
      active: true,
      mustChangePassword: true,
    });
    expect(res.body.temporaryPassword).toHaveLength(20);
    expect(supabase.created).toEqual([{ email: "new.agent@example.test", password: res.body.temporaryPassword }]);
    expect(tables.audit).toEqual([
      {
        actorId: ids.admin,
        action: "user.create",
        entity: "profile",
        entityId: NEW_ID,
        before: null,
        after: { email: "new.agent@example.test", roleKey: "team_lead", fullName: "New Agent", team: "alpha", vicidialUser: "1009" },
      },
    ]);
    expect(JSON.stringify(tables.audit)).not.toContain(res.body.temporaryPassword);
  });

  it("503 when user creation is not set up (no secret key); the rest of the api works", async () => {
    const { send } = await setup(null);
    const res = await send("POST", "/admin/users", NEW_USER);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("service_unavailable");
    expect((await send("GET", "/admin/users")).status).toBe(200);
  });

  it("needs users.manage; checks the body and the role before asking Supabase", async () => {
    const supabase = fakeAuthAdmin();
    const { send } = await setup(supabase.authAdmin);
    expect((await send("POST", "/admin/users", NEW_USER, ids.manager)).status).toBe(403);
    for (const bad of [
      { ...NEW_USER, email: "not-an-email" },
      { ...NEW_USER, roleKey: "boss" },
      { ...NEW_USER, roleKey: undefined },
      { ...NEW_USER, extra: 1 },
    ]) {
      expect((await send("POST", "/admin/users", bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(supabase.created).toEqual([]);
  });

  it("409 when a profile has the email (Supabase not asked) or Supabase already has the login", async () => {
    const supabase = fakeAuthAdmin();
    const { send } = await setup(supabase.authAdmin);
    expect((await send("POST", "/admin/users", { ...NEW_USER, email: "0002@example.test" })).status).toBe(409);
    expect(supabase.created).toEqual([]);

    const exists = fakeAuthAdmin({ create: async () => Promise.reject(new AuthUserExists()) });
    const second = await setup(exists.authAdmin);
    const res = await second.send("POST", "/admin/users", NEW_USER);
    expect(res.status).toBe(409);
    expect(second.tables.profiles.has(NEW_ID)).toBe(false);
  });

  it("502 when Supabase fails; no profile is made", async () => {
    const failing = fakeAuthAdmin({ create: async () => Promise.reject(new AuthAdminError(500, null)) });
    const { send, tables } = await setup(failing.authAdmin);
    const res = await send("POST", "/admin/users", NEW_USER);
    expect(res.status).toBe(502);
    expect(tables.profiles.has(NEW_ID)).toBe(false);
    expect(tables.audit).toEqual([]);
  });

  it("removes the Supabase login again when the profile cannot be saved", async () => {
    const supabase = fakeAuthAdmin();
    const { send, tables } = await setup(supabase.authAdmin, {
      wrapAdmin: (store) => ({
        read: store.read,
        write: () => Promise.reject(new Error("database down")),
      }),
    });
    const res = await send("POST", "/admin/users", NEW_USER);
    expect(res.status).toBe(500);
    expect(supabase.deleted).toEqual([NEW_ID]);
    expect(tables.profiles.has(NEW_ID)).toBe(false);
  });

  it("a profile made at the same moment (unique email) -> 409, and the login is removed", async () => {
    const supabase = fakeAuthAdmin();
    const { send, addProfile } = await setup(supabase.authAdmin);
    // Another admin created a profile with the same email after our check.
    supabase.authAdmin.createUser = async (input) => {
      supabase.created.push(input);
      addProfile({ id: "00000000-0000-4000-8000-0000000000bb", roleKey: "agent", email: input.email });
      return { id: NEW_ID };
    };
    const res = await send("POST", "/admin/users", NEW_USER);
    expect(res.status).toBe(409);
    expect(supabase.deleted).toEqual([NEW_ID]);
  });
});

describe("forced password change", () => {
  it("/api/me shows mustChangePassword; POST /api/me/password-changed clears it once, with an audit row", async () => {
    const supabase = fakeAuthAdmin();
    const { send, tables } = await setup(supabase.authAdmin);
    await send("POST", "/admin/users", NEW_USER);
    tables.audit.length = 0;

    const before = await send("GET", "/me", undefined, NEW_ID);
    expect(before.body).toMatchObject({ email: "new.agent@example.test", mustChangePassword: true });

    const changed = await send("POST", "/me/password-changed", undefined, NEW_ID);
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ id: NEW_ID, mustChangePassword: false });
    expect((await send("GET", "/me", undefined, NEW_ID)).body.mustChangePassword).toBe(false);

    await send("POST", "/me/password-changed", undefined, NEW_ID); // again: nothing to do
    expect(tables.audit).toEqual([
      {
        actorId: NEW_ID,
        action: "user.password_changed",
        entity: "profile",
        entityId: NEW_ID,
        before: { mustChangePassword: true },
        after: { mustChangePassword: false },
      },
    ]);
  });

  it("users who never had a temporary password: false, and the call changes nothing", async () => {
    const { send, tables } = await setup(null);
    expect((await send("GET", "/me")).body.mustChangePassword).toBe(false);
    expect((await send("POST", "/me/password-changed")).body.mustChangePassword).toBe(false);
    expect(tables.audit).toEqual([]);
  });
});
