// The default roles and the rule for giving them permissions, used by the seed
// (`prisma/seed.ts`). Kept here, without a database, so the rule can be tested.
import { ADMIN_ROLE_KEY, PENDING_ROLE_KEY, PERMISSION_KEYS, type PermissionKey } from "./permission-keys";

export type DefaultRole = { key: string; name: string; description: string; permissions: readonly PermissionKey[] };

export const DEFAULT_ROLES: readonly DefaultRole[] = [
  { key: ADMIN_ROLE_KEY, name: "Admin", description: "Full access", permissions: PERMISSION_KEYS },
  {
    key: "sales_manager",
    name: "Sales manager",
    description: "Floor, agents, calls and results",
    permissions: [
      "live_floor.view",
      "agents.view",
      "calls.view",
      "calls.listen",
      "transfers.view",
      "callbacks.view",
      "reports.export",
      "data.all_teams",
    ],
  },
  {
    key: "team_lead",
    name: "Team lead",
    description: "Floor, agents and calls of their own team",
    permissions: ["live_floor.view", "agents.view", "calls.view", "calls.listen", "callbacks.view"],
  },
  {
    key: "hr",
    name: "HR",
    description: "Attendance and agent time",
    permissions: ["agents.view", "hr.view", "reports.export", "data.all_teams"],
  },
  {
    key: "qa",
    name: "QA",
    description: "Calls, transcripts and QA review",
    permissions: [
      "calls.view",
      "calls.view_pii",
      "calls.listen",
      "calls.transcript",
      "qa.view",
      "qa.review",
      "data.all_teams",
    ],
  },
  {
    key: "agent",
    name: "Agent",
    description: "Own stats and own QA results",
    permissions: ["agents.view_own", "qa.view_own"],
  },
  {
    // Given to every new login. They can log in but see nothing until an admin gives a real role.
    key: PENDING_ROLE_KEY,
    name: "Waiting for approval",
    description: "New user, no access yet",
    permissions: [],
  },
];

/**
 * Which default permissions the seed adds to a role. An admin may remove a permission from a
 * role on purpose, so the seed must never put it back:
 * - a role that is new in the database gets all its default permissions;
 * - an existing role only gets the default permissions that are new in the database (added
 *   to the `permissions` table in this same seed run).
 */
export function rolePermissionsToAdd(
  role: Pick<DefaultRole, "permissions">,
  roleIsNew: boolean,
  newPermissionKeys: ReadonlySet<string>,
): PermissionKey[] {
  return roleIsNew ? [...role.permissions] : role.permissions.filter((key) => newPermissionKeys.has(key));
}

// ---------------------------------------------------------------------------
// Default outcome categories and status mappings (Task 05)
// ---------------------------------------------------------------------------

export type DefaultCategory = { key: string; name: string; color: string; isSuccess: boolean; sortOrder: number };

/**
 * The owner's outcome categories (final scope). The keys matter: the api counts a call as a
 * contact unless its category is one of NON_CONTACT_CATEGORY_KEYS.
 */
export const DEFAULT_OUTCOME_CATEGORIES: readonly DefaultCategory[] = [
  { key: "appointment_set", name: "Appointment set", color: "#16a34a", isSuccess: true, sortOrder: 1 },
  { key: "callback", name: "Callback", color: "#2563eb", isSuccess: false, sortOrder: 2 },
  { key: "potential", name: "Potential", color: "#9333ea", isSuccess: false, sortOrder: 3 },
  { key: "email_or_number_collected", name: "Email or number collected", color: "#0891b2", isSuccess: false, sortOrder: 4 },
  { key: "not_interested", name: "Not interested", color: "#dc2626", isSuccess: false, sortOrder: 5 },
  { key: "no_answer", name: "No answer", color: "#6b7280", isSuccess: false, sortOrder: 6 },
  { key: "voicemail", name: "Voicemail", color: "#a16207", isSuccess: false, sortOrder: 7 },
  { key: "ringing", name: "Ringing", color: "#64748b", isSuccess: false, sortOrder: 8 },
  { key: "dead_call", name: "Dead call", color: "#1f2937", isSuccess: false, sortOrder: 9 },
];

/** Calls in these categories did not reach a person: they are not contacts. */
export const NON_CONTACT_CATEGORY_KEYS: readonly string[] = ["no_answer", "voicemail", "ringing", "dead_call"];

/** VICIdial status -> category key, for every campaign ("*"). Other statuses wait for the owner. */
export const DEFAULT_STATUS_MAPPINGS: readonly { status: string; categoryKey: string }[] = [
  { status: "SALE", categoryKey: "appointment_set" },
  { status: "CALLBK", categoryKey: "callback" },
  { status: "NI", categoryKey: "not_interested" },
  { status: "N", categoryKey: "no_answer" },
  { status: "A", categoryKey: "voicemail" },
  { status: "DAIR", categoryKey: "dead_call" },
];

/** The categories are added only to an empty table: an admin's own list is never touched. */
export function categoriesToSeed(existingCategories: number): readonly DefaultCategory[] {
  return existingCategories === 0 ? DEFAULT_OUTCOME_CATEGORIES : [];
}

/**
 * Default mappings that can be added: the status exists, the category key exists (an admin may
 * have made other categories), and the status has no "*" mapping yet (never overwrite one).
 */
export function mappingsToSeed(
  knownStatuses: ReadonlySet<string>,
  categoryIdByKey: ReadonlyMap<string, number>,
  statusesWithStarMapping: ReadonlySet<string>,
): { status: string; campaignId: "*"; outcomeCategoryId: number }[] {
  return DEFAULT_STATUS_MAPPINGS.flatMap(({ status, categoryKey }) => {
    const outcomeCategoryId = categoryIdByKey.get(categoryKey);
    if (outcomeCategoryId === undefined || !knownStatuses.has(status) || statusesWithStarMapping.has(status)) return [];
    return [{ status, campaignId: "*" as const, outcomeCategoryId }];
  });
}
