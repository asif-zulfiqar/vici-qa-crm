// An in-memory AdminStore over the fake tables of createFakeDb (test/fakes.ts).
// Like the real one:
// - write() runs one at a time, and when the function throws every table goes back to how it
//   was before (a rollback), so a refused change leaves no half-written rows or audit rows;
// - lists come back in the same order as the Prisma queries.
import type { AdminDb, AdminStore, CategoryRecord, MappingRecord, StatusRecord } from "../src/services/admin-store";
import type { createFakeDb } from "./fakes";

type Tables = ReturnType<typeof createFakeDb>["tables"];

const byText = <T>(pick: (item: T) => string) => (a: T, b: T) => (pick(a) < pick(b) ? -1 : pick(a) > pick(b) ? 1 : 0);

function createFakeAdminDb(tables: Tables): AdminDb {
  const category = (id: number): CategoryRecord | null => {
    const row = tables.categories.find((c) => c.id === id);
    return row ? { ...row, mappingCount: tables.mappings.filter((m) => m.outcomeCategoryId === id).length } : null;
  };
  const mappingRecord = (row: Tables["mappings"][number]): MappingRecord => {
    const cat = tables.categories.find((c) => c.id === row.outcomeCategoryId)!;
    return { id: row.id, status: row.status, campaignId: row.campaignId, category: { id: cat.id, key: cat.key, name: cat.name } };
  };
  const statusRecord = (status: string): StatusRecord | null => {
    const row = tables.statuses.get(status);
    if (!row) return null;
    const mappings = tables.mappings
      .filter((m) => m.status === status)
      .sort(byText((m) => m.campaignId))
      .map(mappingRecord);
    return { status, name: row.name, firstSeenAt: row.firstSeenAt, mappings };
  };
  const metaKey = (userId: string, permissionKey: string) => `${userId} ${permissionKey}`;

  return {
    async profiles() {
      return [...tables.profiles.values()].sort(byText((p) => p.email)).map((p) => {
        const role = tables.roles.get(p.roleKey)!;
        const overrides = [...(tables.overrides.get(p.id) ?? new Map<string, boolean>())]
          .map(([permissionKey, granted]) => ({
            permissionKey,
            granted,
            ...(tables.overrideMeta.get(metaKey(p.id, permissionKey)) ?? { createdAt: p.createdAt, createdBy: null }),
          }))
          .sort(byText((o) => o.permissionKey));
        return { ...p, roleName: role.name, rolePermissions: [...role.permissions], overrides };
      });
    },
    async role(key) {
      const role = tables.roles.get(key);
      return role ? { key, name: role.name, permissions: [...role.permissions] } : null;
    },
    async updateProfile(id, change) {
      const row = tables.profiles.get(id);
      if (!row) throw new Error("fake: no such profile");
      if (change.roleKey !== undefined && !tables.roles.has(change.roleKey)) throw new Error("fake: no such role");
      Object.assign(row, change);
    },
    async createProfile({ roleKey, ...profile }) {
      if (!tables.roles.has(roleKey)) throw new Error("fake: no such role");
      // Like the unique keys of the real table.
      if (tables.profiles.has(profile.id) || [...tables.profiles.values()].some((p) => p.email === profile.email))
        throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
      tables.profiles.set(profile.id, { ...profile, roleKey, active: true, createdAt: new Date() });
    },
    async permissionExists(key) {
      return tables.permissions.has(key);
    },
    async setOverride(userId, permissionKey, granted, createdBy) {
      const forUser = tables.overrides.get(userId) ?? new Map<string, boolean>();
      forUser.set(permissionKey, granted);
      tables.overrides.set(userId, forUser);
      tables.overrideMeta.set(metaKey(userId, permissionKey), { createdAt: new Date(), createdBy });
    },
    async deleteOverride(userId, permissionKey) {
      tables.overrideMeta.delete(metaKey(userId, permissionKey));
      return tables.overrides.get(userId)?.delete(permissionKey) ?? false;
    },
    async roles() {
      return [...tables.roles]
        .map(([key, role]) => ({
          key,
          name: role.name,
          description: null,
          isSystem: true,
          permissions: [...role.permissions].sort(),
          userCount: [...tables.profiles.values()].filter((p) => p.roleKey === key).length,
        }))
        .sort(byText((r) => r.name));
    },
    async permissions() {
      return [...tables.permissions].map(([key, description]) => ({ key, description })).sort(byText((p) => p.key));
    },

    async categories() {
      return tables.categories
        .map((c) => category(c.id)!)
        .sort((a, b) => a.sortOrder - b.sortOrder || byText<CategoryRecord>((c) => c.name)(a, b));
    },
    async category(id) {
      return category(id);
    },
    async categoryKeyExists(key) {
      return tables.categories.some((c) => c.key === key);
    },
    async createCategory(input) {
      if (tables.categories.some((c) => c.key === input.key)) throw new Error("fake: unique key");
      const id = tables.nextId++;
      tables.categories.push({ id, ...input, active: true });
      return id;
    },
    async updateCategory(id, change) {
      const row = tables.categories.find((c) => c.id === id);
      if (!row) throw new Error("fake: no such category");
      Object.assign(row, change);
    },

    async statuses() {
      return [...tables.statuses.keys()].sort().map((status) => statusRecord(status)!);
    },
    async status(status) {
      return statusRecord(status);
    },
    async renameStatus(status, name) {
      const row = tables.statuses.get(status);
      if (!row) throw new Error("fake: no such status");
      row.name = name;
    },
    async callCounts() {
      return new Map(tables.callCounts);
    },
    async callCount(status) {
      return tables.callCounts.get(status) ?? 0;
    },
    async campaignExists(campaignId) {
      return tables.campaigns.has(campaignId);
    },
    async mapping(status, campaignId) {
      const row = tables.mappings.find((m) => m.status === status && m.campaignId === campaignId);
      return row ? mappingRecord(row) : null;
    },
    async mappingById(id) {
      const row = tables.mappings.find((m) => m.id === id);
      return row ? mappingRecord(row) : null;
    },
    async saveMapping(status, campaignId, outcomeCategoryId) {
      if (!tables.statuses.has(status) || !tables.categories.some((c) => c.id === outcomeCategoryId))
        throw new Error("fake: foreign key");
      const row = tables.mappings.find((m) => m.status === status && m.campaignId === campaignId);
      if (row) row.outcomeCategoryId = outcomeCategoryId;
      else tables.mappings.push({ id: tables.nextId++, status, campaignId, outcomeCategoryId });
    },
    async deleteMapping(id) {
      const index = tables.mappings.findIndex((m) => m.id === id);
      if (index < 0) throw new Error("fake: no such mapping");
      tables.mappings.splice(index, 1);
    },

    async settings() {
      return [...tables.settings.values()].map((row) => structuredClone(row));
    },
    async setting(key) {
      const row = tables.settings.get(key);
      return row ? structuredClone(row) : null;
    },
    async saveSetting(key, value, updatedBy) {
      tables.settings.set(key, { key, value: structuredClone(value), updatedAt: new Date(), updatedBy });
    },

    async audit(entry) {
      // Stored as JSON, like the real column (null and undefined -> null).
      tables.audit.push({
        ...entry,
        before: entry.before === undefined ? null : structuredClone(entry.before),
        after: entry.after === undefined ? null : structuredClone(entry.after),
      });
    },
  };
}

export function createFakeAdminStore(tables: Tables): AdminStore {
  let queue: Promise<unknown> = Promise.resolve();
  return {
    read: (fn) => fn(createFakeAdminDb(tables)),
    write: (fn) => {
      const run = queue.then(async () => {
        const before = structuredClone({ ...tables });
        try {
          return await fn(createFakeAdminDb(tables));
        } catch (error) {
          Object.assign(tables, before); // rollback
          throw error;
        }
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
}
