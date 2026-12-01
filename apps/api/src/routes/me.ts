// GET /api/me: who am I, and what may I do. The dashboard uses the permission keys to hide
// menus; the server still checks every route itself.
// POST /api/me/password-changed: the browser calls it after the user chose a new password with
// Supabase (supabase.auth.updateUser). It clears mustChangePassword (any logged-in user, no
// body). The api cannot see the password itself; Supabase checks and stores it.
import type { MeResponse, PasswordChangedResponse } from "@vici/shared";
import type { Access } from "@vici/db";
import { ANY_USER, type RouteRegistrar } from "../http/route";
import type { AdminStore } from "../services/admin-store";

const present = (access: Access, mustChangePassword: boolean): MeResponse => {
  const { profile } = access;
  return {
    id: profile.id,
    email: profile.email,
    fullName: profile.fullName,
    role: profile.role,
    vicidialUser: profile.vicidialUser,
    team: profile.team,
    active: profile.active,
    mustChangePassword,
    permissions: [...access.permissions].sort(),
  };
};

export function meRoutes(r: RouteRegistrar, admin: AdminStore): void {
  r.get("/me", ANY_USER, (_req, res, { access }) => {
    res.json(present(access, access.profile.mustChangePassword));
  });

  r.post("/me/password-changed", ANY_USER, async (_req, res, { access }) => {
    const userId = access.profile.id;
    // Only a change writes (and audits); calling it again does nothing.
    if (access.profile.mustChangePassword) {
      await admin.write(async (db) => {
        await db.updateProfile(userId, { mustChangePassword: false });
        await db.audit({
          actorId: userId,
          action: "user.password_changed",
          entity: "profile",
          entityId: userId,
          before: { mustChangePassword: true },
          after: { mustChangePassword: false },
        });
      });
    }
    const body: PasswordChangedResponse = present(access, false);
    res.json(body);
  });
}
