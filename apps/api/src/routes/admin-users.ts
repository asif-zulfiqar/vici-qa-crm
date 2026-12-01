// Admin: users, roles and permissions (R21). Every route needs users.manage.
//   GET    /api/admin/users                                 AdminUsersResponse
//   POST   /api/admin/users                                 201 AdminCreateUserResponse (a new login
//                                                           with a temporary password, see below)
//   PATCH  /api/admin/users/:id                             AdminUser   (roleKey, fullName, vicidialUser, team, active)
//   PUT    /api/admin/users/:id/overrides/:permissionKey    AdminUser   body { granted: boolean }
//   DELETE /api/admin/users/:id/overrides/:permissionKey    AdminUser   (back to what the role gives)
//   GET    /api/admin/roles                                 AdminRolesResponse
//   GET    /api/admin/permissions                           AdminPermissionsResponse
//
// Each write, in ONE transaction: re-read everybody -> the admin still has users.manage (403)
// -> lock-out rules (409) -> write -> audit_log row. A change that changes nothing writes
// nothing. The user's very next request sees the change (permissions are read per request).
import { z } from "zod";
import { combinePermissions } from "@vici/db";
import type {
  AdminCreateUserResponse,
  AdminPermissionsResponse,
  AdminRolesResponse,
  AdminUser,
  AdminUsersResponse,
} from "@vici/shared";
import { badGateway, badRequest, conflict, forbidden, notFound, serviceUnavailable } from "../http/errors";
import type { RouteRegistrar } from "../http/route";
import { parseInput } from "../http/validate";
import { lockoutProblem, type ManageState } from "../lib/lockout";
import { temporaryPassword } from "../lib/password";
import { iso, text } from "../lib/query";
import type { AdminDb, AdminStore, ProfileChange, ProfileState } from "../services/admin-store";
import { AuthUserExists, type AuthAdmin } from "../services/auth-admin";

const userParams = z.object({ id: z.guid("is not a user id") });
const overrideParams = userParams.extend({
  permissionKey: z.string().regex(/^[a-z_]{1,40}(\.[a-z_]{1,40}){1,3}$/, "is not a permission key"),
});

const ROLE_KEY = /^[a-z][a-z0-9_]{0,39}$/;

const userChange = z
  .strictObject({
    roleKey: z.string().regex(ROLE_KEY, "is not a role key").optional(),
    fullName: z.string().trim().min(1, "must not be empty").max(100, "is too long").nullable().optional(),
    vicidialUser: text.nullable().optional(),
    team: text.nullable().optional(),
    active: z.boolean().optional(),
  })
  .refine((change) => Object.keys(change).length > 0, "nothing to change");

const overrideBody = z.strictObject({ granted: z.boolean() });


const newUser = z.strictObject({
  email: z
    .string()
    .trim()
    .max(254, "is too long")
    .transform((value) => value.toLowerCase())
    .pipe(z.email("is not an email")),
  roleKey: z.string().regex(ROLE_KEY, "is not a role key"),
  fullName: z.string().trim().min(1, "must not be empty").max(100, "is too long").nullable().optional(),
  vicidialUser: text.nullable().optional(),
  team: text.nullable().optional(),
});

const isUniqueViolation = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";

/** Role + grants - removals; nothing at all when inactive (same rule as every request). */
export function permissionsOf(profile: Pick<ProfileState, "active" | "rolePermissions" | "overrides">): Set<string> {
  return profile.active ? combinePermissions(profile.rolePermissions, profile.overrides) : new Set();
}

const manageState = (profile: ProfileState): ManageState => ({
  active: profile.active,
  canManage: permissionsOf(profile).has("users.manage"),
});

export function presentUser(profile: ProfileState): AdminUser {
  return {
    id: profile.id,
    email: profile.email,
    fullName: profile.fullName,
    role: { key: profile.roleKey, name: profile.roleName },
    vicidialUser: profile.vicidialUser,
    team: profile.team,
    active: profile.active,
    mustChangePassword: profile.mustChangePassword,
    createdAt: iso(profile.createdAt),
    overrides: profile.overrides.map((o) => ({ ...o, createdAt: iso(o.createdAt) })),
    permissions: [...permissionsOf(profile)].sort(),
  };
}

/**
 * The checks every user change makes inside its transaction. `preview` shows the target as it
 * would be after the change. Returns the target as it is now.
 */
async function checkUserChange(
  db: AdminDb,
  actorId: string,
  targetId: string,
  preview: (target: ProfileState) => ProfileState,
): Promise<ProfileState> {
  const profiles = await db.profiles();
  // The admin may have lost users.manage a moment ago (another admin's change).
  const actor = profiles.find((p) => p.id === actorId);
  if (!actor || !manageState(actor).canManage) throw forbidden();
  const target = profiles.find((p) => p.id === targetId);
  if (!target) throw notFound("no such user");

  const after = preview(target);
  const managersAfter = profiles.filter((p) => manageState(p.id === targetId ? after : p).canManage).length;
  const problem = lockoutProblem({
    actorId,
    targetId,
    before: manageState(target),
    after: manageState(after),
    managersAfter,
  });
  if (problem) throw conflict(problem);
  return target;
}

async function reloadUser(db: AdminDb, id: string): Promise<AdminUser> {
  const profile = (await db.profiles()).find((p) => p.id === id);
  if (!profile) throw notFound("no such user");
  return presentUser(profile);
}

const EDITABLE = ["roleKey", "fullName", "vicidialUser", "team", "active"] as const;

export function adminUserRoutes(r: RouteRegistrar, admin: AdminStore, authAdmin: AuthAdmin | null): void {
  r.get("/admin/users", "users.manage", async (_req, res) => {
    const profiles = await admin.read((db) => db.profiles());
    const body: AdminUsersResponse = { items: profiles.map(presentUser) };
    res.json(body);
  });

  // A new login (Supabase Auth, already confirmed) with a temporary password shown ONCE, and
  // its profile with the chosen role. The user must choose a new password at first login.
  // Order: checks -> Supabase login -> profile + audit row (one transaction). If the profile
  // cannot be saved, the Supabase login is removed again, so no half-made user is left.
  r.post("/admin/users", "users.manage", async (req, res, { access }) => {
    if (!authAdmin) throw serviceUnavailable("creating users is not set up on this server (SUPABASE_SECRET_KEY)");
    const input = parseInput(newUser, req.body, "body");
    const actorId = access.profile.id;

    const [role, profiles] = await admin.read((db) => Promise.all([db.role(input.roleKey), db.profiles()]));
    if (!role) throw badRequest("invalid body", [{ path: "body.roleKey", message: "is not a role" }]);
    if (profiles.some((p) => p.email === input.email)) throw conflict("a user with this email already exists");

    const password = temporaryPassword();
    let authUser: { id: string };
    try {
      authUser = await authAdmin.createUser({ email: input.email, password });
    } catch (error) {
      if (error instanceof AuthUserExists) throw conflict("a login with this email already exists in Supabase");
      // The status and Supabase's error code only: never the email or the key.
      req.log.error({ err: error instanceof Error ? error.message : "unknown" }, "Supabase did not create the login");
      throw badGateway("Supabase did not create the login; try again later");
    }

    let user: AdminUser;
    try {
      user = await admin.write(async (db) => {
        await db.createProfile({
          id: authUser.id,
          email: input.email,
          fullName: input.fullName ?? null,
          roleKey: role.key,
          vicidialUser: input.vicidialUser ?? null,
          team: input.team ?? null,
          mustChangePassword: true,
        });
        await db.audit({
          actorId,
          action: "user.create",
          entity: "profile",
          entityId: authUser.id,
          // Never the password.
          after: {
            email: input.email,
            roleKey: role.key,
            fullName: input.fullName ?? null,
            team: input.team ?? null,
            vicidialUser: input.vicidialUser ?? null,
          },
        });
        return reloadUser(db, authUser.id);
      });
    } catch (error) {
      try {
        await authAdmin.deleteUser(authUser.id);
      } catch {
        req.log.error({ supabaseUserId: authUser.id }, "could not remove the Supabase login after a failed create");
      }
      if (isUniqueViolation(error)) throw conflict("a user with this email already exists");
      throw error;
    }

    res.setHeader("Cache-Control", "no-store");
    const body: AdminCreateUserResponse = { user, temporaryPassword: password };
    res.status(201).json(body);
  });

  r.patch("/admin/users/:id", "users.manage", async (req, res, { access }) => {
    const { id } = parseInput(userParams, req.params, "params");
    const change = parseInput(userChange, req.body, "body");
    const actorId = access.profile.id;

    const body = await admin.write(async (db) => {
      const role = change.roleKey !== undefined ? await db.role(change.roleKey) : null;
      if (change.roleKey !== undefined && !role)
        throw badRequest("invalid body", [{ path: "body.roleKey", message: "is not a role" }]);

      const target = await checkUserChange(db, actorId, id, (t) => ({
        ...t,
        ...(change.fullName !== undefined ? { fullName: change.fullName } : {}),
        ...(change.vicidialUser !== undefined ? { vicidialUser: change.vicidialUser } : {}),
        ...(change.team !== undefined ? { team: change.team } : {}),
        ...(change.active !== undefined ? { active: change.active } : {}),
        ...(role ? { roleKey: role.key, roleName: role.name, rolePermissions: role.permissions } : {}),
      }));

      // Only the fields that really change.
      const changed: ProfileChange = {};
      const before: Record<string, unknown> = {};
      for (const field of EDITABLE) {
        const value = change[field];
        if (value === undefined || value === target[field]) continue;
        Object.assign(changed, { [field]: value });
        before[field] = target[field];
      }
      if (Object.keys(changed).length > 0) {
        await db.updateProfile(id, changed);
        await db.audit({ actorId, action: "user.update", entity: "profile", entityId: id, before, after: changed });
      }
      return reloadUser(db, id);
    });
    res.json(body);
  });

  r.put("/admin/users/:id/overrides/:permissionKey", "users.manage", async (req, res, { access }) => {
    const { id, permissionKey } = parseInput(overrideParams, req.params, "params");
    const { granted } = parseInput(overrideBody, req.body, "body");
    const actorId = access.profile.id;

    const body = await admin.write(async (db) => {
      if (!(await db.permissionExists(permissionKey))) throw notFound("no such permission");
      const target = await checkUserChange(db, actorId, id, (t) => ({
        ...t,
        overrides: [
          ...t.overrides.filter((o) => o.permissionKey !== permissionKey),
          { permissionKey, granted, createdAt: new Date(0), createdBy: actorId },
        ],
      }));
      const old = target.overrides.find((o) => o.permissionKey === permissionKey);
      if (old?.granted !== granted) {
        await db.setOverride(id, permissionKey, granted, actorId);
        await db.audit({
          actorId,
          action: "user.override.set",
          entity: "profile",
          entityId: id,
          before: { permissionKey, granted: old?.granted ?? null },
          after: { permissionKey, granted },
        });
      }
      return reloadUser(db, id);
    });
    res.json(body);
  });

  r.delete("/admin/users/:id/overrides/:permissionKey", "users.manage", async (req, res, { access }) => {
    const { id, permissionKey } = parseInput(overrideParams, req.params, "params");
    const actorId = access.profile.id;

    const body = await admin.write(async (db) => {
      const target = await checkUserChange(db, actorId, id, (t) => ({
        ...t,
        overrides: t.overrides.filter((o) => o.permissionKey !== permissionKey),
      }));
      const old = target.overrides.find((o) => o.permissionKey === permissionKey);
      if (old) {
        await db.deleteOverride(id, permissionKey);
        await db.audit({
          actorId,
          action: "user.override.remove",
          entity: "profile",
          entityId: id,
          before: { permissionKey, granted: old.granted },
          after: { permissionKey, granted: null },
        });
      }
      return reloadUser(db, id);
    });
    res.json(body);
  });

  r.get("/admin/roles", "users.manage", async (_req, res) => {
    const body: AdminRolesResponse = { items: await admin.read((db) => db.roles()) };
    res.json(body);
  });

  r.get("/admin/permissions", "users.manage", async (_req, res) => {
    const body: AdminPermissionsResponse = { items: await admin.read((db) => db.permissions()) };
    res.json(body);
  });
}
