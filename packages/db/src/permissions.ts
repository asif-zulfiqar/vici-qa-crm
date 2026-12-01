// Effective permissions of one user =
//   permissions of their role + overrides with granted = true − overrides with granted = false.
// The api calls this on every request, so a change by an admin works immediately
// (permissions are never stored inside the login token).
import { prisma } from "./client";
import { Prisma, type PrismaClient } from "./generated/prisma/client";
import { PENDING_ROLE_KEY } from "./permission-keys";

export type PermissionOverride = { permissionKey: string; granted: boolean };

/** The part of the Prisma client this module needs. Tests pass a fake. */
export type PermissionsDb = Pick<PrismaClient, "profile" | "$queryRaw">;

/** What the api knows about the user behind a request. */
export type AccessProfile = {
  id: string;
  email: string;
  fullName: string | null;
  role: { key: string; name: string };
  vicidialUser: string | null;
  team: string | null;
  active: boolean;
  /** Created by an admin with a temporary password: the dashboard asks for a new one first. */
  mustChangePassword: boolean;
};

export type Access = { profile: AccessProfile; permissions: Set<string> };

/** Pure rule, no database: role permissions plus grants, minus removals. */
export function combinePermissions(
  rolePermissions: Iterable<string>,
  overrides: Iterable<PermissionOverride>,
): Set<string> {
  const result = new Set(rolePermissions);
  for (const override of overrides) {
    if (override.granted) result.add(override.permissionKey);
    else result.delete(override.permissionKey);
  }
  return result;
}

/** One row with everything about a user's access (the answer of ACCESS_QUERY). */
export type AccessRow = {
  id: string;
  email: string;
  fullName: string | null;
  vicidialUser: string | null;
  team: string | null;
  active: boolean;
  mustChangePassword: boolean;
  roleKey: string;
  roleName: string;
  rolePermissions: string[];
  overrides: PermissionOverride[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The profile, its role, the role's permissions and the user's overrides in ONE query (one
 * round trip on every api request; Prisma's nested select needs three). The user id is a
 * parameter.
 */
export const accessQuery = (userId: string) => Prisma.sql`
  SELECT p."id"::text AS "id", p."email", p."full_name" AS "fullName", p."vicidial_user" AS "vicidialUser",
         p."team", p."active", p."must_change_password" AS "mustChangePassword",
         r."key" AS "roleKey", r."name" AS "roleName",
         COALESCE((SELECT json_agg(rp."permission_key" ORDER BY rp."permission_key")
                   FROM "role_permissions" rp WHERE rp."role_id" = r."id"), '[]'::json) AS "rolePermissions",
         COALESCE((SELECT json_agg(json_build_object('permissionKey', o."permission_key", 'granted', o."granted")
                                   ORDER BY o."permission_key")
                   FROM "user_permission_overrides" o WHERE o."user_id" = p."id"), '[]'::json) AS "overrides"
  FROM "profiles" p JOIN "roles" r ON r."id" = p."role_id"
  WHERE p."id" = ${userId}::uuid`;

const isText = (v: unknown): v is string => typeof v === "string";
const isTextOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";

/** A json column, whether the driver already parsed it or gives the text. */
const jsonValue = (value: unknown): unknown => {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
};

/** Checks the row's shape (database answers are external input too). Throws on anything odd. */
export function parseAccessRow(row: unknown): AccessRow {
  const raw = row as Record<string, unknown> | null;
  const r: Record<string, unknown> | null =
    raw && typeof raw === "object"
      ? { ...raw, rolePermissions: jsonValue(raw.rolePermissions), overrides: jsonValue(raw.overrides) }
      : null;
  const overrides = r?.overrides;
  const ok =
    r !== null &&
    typeof r === "object" &&
    isText(r.id) &&
    isText(r.email) &&
    isTextOrNull(r.fullName) &&
    isTextOrNull(r.vicidialUser) &&
    isTextOrNull(r.team) &&
    typeof r.active === "boolean" &&
    typeof r.mustChangePassword === "boolean" &&
    isText(r.roleKey) &&
    isText(r.roleName) &&
    Array.isArray(r.rolePermissions) &&
    (r.rolePermissions as unknown[]).every(isText) &&
    Array.isArray(overrides) &&
    overrides.every(
      (o) =>
        typeof o === "object" &&
        o !== null &&
        isText((o as { permissionKey?: unknown }).permissionKey) &&
        typeof (o as { granted?: unknown }).granted === "boolean",
    );
  if (!ok) throw new Error("access query returned an unexpected row");
  return r as unknown as AccessRow;
}

/** Pure: the row -> profile + effective permissions. An inactive user gets none (deny by default). */
export function accessFromRow(row: AccessRow): Access {
  return {
    profile: {
      id: row.id,
      email: row.email,
      fullName: row.fullName,
      role: { key: row.roleKey, name: row.roleName },
      vicidialUser: row.vicidialUser,
      team: row.team,
      active: row.active,
      mustChangePassword: row.mustChangePassword,
    },
    permissions: row.active ? combinePermissions(row.rolePermissions, row.overrides) : new Set<string>(),
  };
}

/**
 * Loads a user's profile and effective permissions in one query. Returns null when there is no
 * profile (or the id is not a uuid). An inactive user gets an empty permission set, so they can
 * do nothing (deny by default).
 */
export async function getAccess(userId: string, db: PermissionsDb = prisma): Promise<Access | null> {
  if (!UUID.test(userId)) return null;
  const rows = await db.$queryRaw<unknown[]>(accessQuery(userId));
  return rows.length === 0 ? null : accessFromRow(parseAccessRow(rows[0]));
}

/** Effective permissions only. Unknown or inactive users get an empty set. */
export async function getEffectivePermissions(
  userId: string,
  db: PermissionsDb = prisma,
): Promise<Set<string>> {
  return (await getAccess(userId, db))?.permissions ?? new Set();
}

/** The profile's email belongs to another account (for example a deleted and re-made user). */
export class ProfileEmailTaken extends Error {
  constructor() {
    super("a profile with this email already belongs to another account");
    this.name = "ProfileEmailTaken";
  }
}

/** Prisma's error code for a unique constraint violation. */
function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

/**
 * Makes sure a profile exists for a logged-in user: a new one gets role `pending` and
 * `active = true`. An upsert, so two parallel first requests cannot make two profiles. If both
 * try to insert at the same moment, one fails on the unique id; that one checks the profile
 * now exists and carries on.
 */
export async function ensureProfile(
  user: { id: string; email: string },
  db: PermissionsDb = prisma,
): Promise<void> {
  const email = user.email.toLowerCase();
  try {
    await db.profile.upsert({
      where: { id: user.id },
      create: { id: user.id, email, active: true, role: { connect: { key: PENDING_ROLE_KEY } } },
      update: {},
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = await db.profile.findUnique({ where: { id: user.id }, select: { id: true } });
    if (!existing) throw new ProfileEmailTaken();
  }
}
