// Database access of the admin routes: users and overrides, roles, outcome categories,
// VICIdial statuses, status mappings, settings and the audit log.
//
// The routes hold the rules (lock-out, "key never changes", ...); this file only reads and
// writes. Tests use an in-memory version with the same methods (test/fake-admin-store.ts), so
// the real rules run in tests.
//
//   read(fn)   plain reads, no transaction.
//   write(fn)  ONE transaction: the check, the change and its audit_log row are saved together
//              or not at all. Admin writes also run one at a time (a Postgres advisory lock),
//              so two admins cannot both pass the "last admin" check at the same moment.
import type { Prisma, PrismaClient } from "@vici/db";

export type OverrideRecord = { permissionKey: string; granted: boolean; createdAt: Date; createdBy: string | null };

/** A profile with everything needed to work out its permissions. */
export type ProfileState = {
  id: string;
  email: string;
  fullName: string | null;
  roleKey: string;
  roleName: string;
  rolePermissions: string[];
  vicidialUser: string | null;
  team: string | null;
  active: boolean;
  mustChangePassword: boolean;
  createdAt: Date;
  overrides: OverrideRecord[];
};

export type ProfileChange = {
  roleKey?: string;
  fullName?: string | null;
  vicidialUser?: string | null;
  team?: string | null;
  active?: boolean;
  mustChangePassword?: boolean;
};

/** A new profile for a login just created in Supabase Auth (`id` = its user id). Active. */
export type NewProfile = {
  id: string;
  email: string;
  fullName: string | null;
  roleKey: string;
  vicidialUser: string | null;
  team: string | null;
  mustChangePassword: boolean;
};

export type RoleRecord = {
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  userCount: number;
};

export type CategoryRecord = {
  id: number;
  key: string;
  name: string;
  color: string | null;
  isSuccess: boolean;
  sortOrder: number;
  active: boolean;
  mappingCount: number;
};

export type CategoryInput = { key: string; name: string; color: string | null; isSuccess: boolean; sortOrder: number };

export type CategoryChange = Partial<Omit<CategoryInput, "key">> & { active?: boolean };

export type MappingRecord = { id: number; status: string; campaignId: string; category: { id: number; key: string; name: string } };

export type StatusRecord = { status: string; name: string | null; firstSeenAt: Date; mappings: MappingRecord[] };

export type SettingRecord = { key: string; value: unknown; updatedAt: Date; updatedBy: string | null };

/** One audit_log row. `before` / `after` hold only what changed (never secrets or phones). */
export type AuditEntry = { actorId: string; action: string; entity: string; entityId: string; before?: unknown; after?: unknown };

export interface AdminDb {
  /** Every profile, by email (a few dozen users). */
  profiles(): Promise<ProfileState[]>;
  role(key: string): Promise<{ key: string; name: string; permissions: string[] } | null>;
  updateProfile(id: string, change: ProfileChange): Promise<void>;
  createProfile(profile: NewProfile): Promise<void>;
  permissionExists(key: string): Promise<boolean>;
  setOverride(userId: string, permissionKey: string, granted: boolean, createdBy: string): Promise<void>;
  /** false when there was no such override. */
  deleteOverride(userId: string, permissionKey: string): Promise<boolean>;
  /** By name. */
  roles(): Promise<RoleRecord[]>;
  /** By key. */
  permissions(): Promise<{ key: string; description: string }[]>;

  /** By sortOrder, then name. */
  categories(): Promise<CategoryRecord[]>;
  category(id: number): Promise<CategoryRecord | null>;
  categoryKeyExists(key: string): Promise<boolean>;
  /** Returns the new id. */
  createCategory(input: CategoryInput): Promise<number>;
  updateCategory(id: number, change: CategoryChange): Promise<void>;

  /** By status; each with its mappings by campaign. */
  statuses(): Promise<StatusRecord[]>;
  status(status: string): Promise<StatusRecord | null>;
  renameStatus(status: string, name: string | null): Promise<void>;
  /** Calls per VICIdial status (calls without a status are left out). */
  callCounts(): Promise<Map<string, number>>;
  callCount(status: string): Promise<number>;
  campaignExists(campaignId: string): Promise<boolean>;
  mapping(status: string, campaignId: string): Promise<MappingRecord | null>;
  mappingById(id: number): Promise<MappingRecord | null>;
  /** Upsert on (status, campaignId). */
  saveMapping(status: string, campaignId: string, outcomeCategoryId: number): Promise<void>;
  deleteMapping(id: number): Promise<void>;

  settings(): Promise<SettingRecord[]>;
  setting(key: string): Promise<SettingRecord | null>;
  saveSetting(key: string, value: unknown, updatedBy: string): Promise<void>;

  audit(entry: AuditEntry): Promise<void>;
}

export interface AdminStore {
  read<T>(fn: (db: AdminDb) => Promise<T>): Promise<T>;
  write<T>(fn: (db: AdminDb) => Promise<T>): Promise<T>;
}

/** Any number; only admin writes use it. pg_advisory_xact_lock frees it at commit or rollback. */
export const ADMIN_WRITE_LOCK = 724_001;

const MAPPING_SELECT = {
  id: true,
  status: true,
  campaignId: true,
  outcomeCategory: { select: { id: true, key: true, name: true } },
} satisfies Prisma.StatusMappingSelect;

const CATEGORY_SELECT = {
  id: true,
  key: true,
  name: true,
  color: true,
  isSuccess: true,
  sortOrder: true,
  active: true,
  _count: { select: { mappings: true } },
} satisfies Prisma.OutcomeCategorySelect;

const STATUS_SELECT = {
  status: true,
  name: true,
  firstSeenAt: true,
  mappings: { select: MAPPING_SELECT, orderBy: { campaignId: "asc" } },
} satisfies Prisma.VicidialStatusSelect;

type MappingRow = Prisma.StatusMappingGetPayload<{ select: typeof MAPPING_SELECT }>;
type CategoryRow = Prisma.OutcomeCategoryGetPayload<{ select: typeof CATEGORY_SELECT }>;
type StatusRow = Prisma.VicidialStatusGetPayload<{ select: typeof STATUS_SELECT }>;

const toMapping = ({ outcomeCategory, ...row }: MappingRow): MappingRecord => ({ ...row, category: outcomeCategory });
const toCategory = ({ _count, ...row }: CategoryRow): CategoryRecord => ({ ...row, mappingCount: _count.mappings });
const toStatus = (row: StatusRow): StatusRecord => ({ ...row, mappings: row.mappings.map(toMapping) });

/** JSON for audit_log.before/after: undefined and null leave the column empty. */
const json = (value: unknown) => (value === undefined || value === null ? undefined : (value as Prisma.InputJsonValue));

function createAdminDb(db: Prisma.TransactionClient): AdminDb {
  return {
    async profiles() {
      const rows = await db.profile.findMany({
        select: {
          id: true,
          email: true,
          fullName: true,
          vicidialUser: true,
          team: true,
          active: true,
          mustChangePassword: true,
          createdAt: true,
          role: { select: { key: true, name: true, permissions: { select: { permissionKey: true } } } },
          overrides: {
            select: { permissionKey: true, granted: true, createdAt: true, createdBy: true },
            orderBy: { permissionKey: "asc" },
          },
        },
        orderBy: { email: "asc" },
      });
      return rows.map(({ role, ...row }) => ({
        ...row,
        roleKey: role.key,
        roleName: role.name,
        rolePermissions: role.permissions.map((p) => p.permissionKey),
      }));
    },

    async role(key) {
      const row = await db.role.findUnique({
        where: { key },
        select: { key: true, name: true, permissions: { select: { permissionKey: true } } },
      });
      return row ? { key: row.key, name: row.name, permissions: row.permissions.map((p) => p.permissionKey) } : null;
    },

    async updateProfile(id, { roleKey, ...fields }) {
      await db.profile.update({
        where: { id },
        data: { ...fields, ...(roleKey !== undefined ? { role: { connect: { key: roleKey } } } : {}) },
      });
    },

    async createProfile({ roleKey, ...profile }) {
      await db.profile.create({ data: { ...profile, active: true, role: { connect: { key: roleKey } } } });
    },

    async permissionExists(key) {
      return (await db.permission.count({ where: { key } })) > 0;
    },

    async setOverride(userId, permissionKey, granted, createdBy) {
      await db.userPermissionOverride.upsert({
        where: { userId_permissionKey: { userId, permissionKey } },
        create: { userId, permissionKey, granted, createdBy },
        update: { granted, createdBy, createdAt: new Date() },
      });
    },

    async deleteOverride(userId, permissionKey) {
      const { count } = await db.userPermissionOverride.deleteMany({ where: { userId, permissionKey } });
      return count > 0;
    },

    async roles() {
      const rows = await db.role.findMany({
        select: {
          key: true,
          name: true,
          description: true,
          isSystem: true,
          permissions: { select: { permissionKey: true }, orderBy: { permissionKey: "asc" } },
          _count: { select: { profiles: true } },
        },
        orderBy: { name: "asc" },
      });
      return rows.map(({ permissions, _count, ...row }) => ({
        ...row,
        permissions: permissions.map((p) => p.permissionKey),
        userCount: _count.profiles,
      }));
    },

    permissions() {
      return db.permission.findMany({ select: { key: true, description: true }, orderBy: { key: "asc" } });
    },

    async categories() {
      const rows = await db.outcomeCategory.findMany({
        select: CATEGORY_SELECT,
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      });
      return rows.map(toCategory);
    },

    async category(id) {
      const row = await db.outcomeCategory.findUnique({ where: { id }, select: CATEGORY_SELECT });
      return row ? toCategory(row) : null;
    },

    async categoryKeyExists(key) {
      return (await db.outcomeCategory.count({ where: { key } })) > 0;
    },

    async createCategory(input) {
      const row = await db.outcomeCategory.create({ data: input, select: { id: true } });
      return row.id;
    },

    async updateCategory(id, change) {
      await db.outcomeCategory.update({ where: { id }, data: change });
    },

    async statuses() {
      const rows = await db.vicidialStatus.findMany({ select: STATUS_SELECT, orderBy: { status: "asc" } });
      return rows.map(toStatus);
    },

    async status(status) {
      const row = await db.vicidialStatus.findUnique({ where: { status }, select: STATUS_SELECT });
      return row ? toStatus(row) : null;
    },

    async renameStatus(status, name) {
      await db.vicidialStatus.update({ where: { status }, data: { name } });
    },

    async callCounts() {
      const groups = await db.call.groupBy({ by: ["status"], where: { status: { not: null } }, _count: { _all: true } });
      return new Map(groups.flatMap((g) => (g.status === null ? [] : [[g.status, g._count._all] as const])));
    },

    callCount(status) {
      return db.call.count({ where: { status } });
    },

    async campaignExists(campaignId) {
      return (await db.campaign.count({ where: { campaignId } })) > 0;
    },

    async mapping(status, campaignId) {
      const row = await db.statusMapping.findUnique({
        where: { status_campaignId: { status, campaignId } },
        select: MAPPING_SELECT,
      });
      return row ? toMapping(row) : null;
    },

    async mappingById(id) {
      const row = await db.statusMapping.findUnique({ where: { id }, select: MAPPING_SELECT });
      return row ? toMapping(row) : null;
    },

    async saveMapping(status, campaignId, outcomeCategoryId) {
      await db.statusMapping.upsert({
        where: { status_campaignId: { status, campaignId } },
        create: { status, campaignId, outcomeCategoryId },
        update: { outcomeCategoryId },
      });
    },

    async deleteMapping(id) {
      await db.statusMapping.delete({ where: { id } });
    },

    settings() {
      return db.setting.findMany({ select: { key: true, value: true, updatedAt: true, updatedBy: true } });
    },

    setting(key) {
      return db.setting.findUnique({ where: { key }, select: { key: true, value: true, updatedAt: true, updatedBy: true } });
    },

    async saveSetting(key, value, updatedBy) {
      const stored = value as Prisma.InputJsonValue;
      await db.setting.upsert({
        where: { key },
        create: { key, value: stored, updatedBy },
        update: { value: stored, updatedBy },
      });
    },

    async audit({ actorId, action, entity, entityId, before, after }) {
      await db.auditLog.create({ data: { actorId, action, entity, entityId, before: json(before), after: json(after) } });
    },
  };
}

export function createPrismaAdminStore(db: PrismaClient): AdminStore {
  return {
    read: (fn) => fn(createAdminDb(db)),
    write: (fn) =>
      db.$transaction(
        async (tx) => {
          // Waits while another admin write runs; freed when this transaction ends.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ADMIN_WRITE_LOCK}::bigint)`;
          return fn(createAdminDb(tx));
        },
        { maxWait: 5_000, timeout: 10_000 },
      ),
  };
}
