// Admin: business outcome categories and the VICIdial status -> category mapping (R16).
// Every route needs outcomes.manage.
//   GET    /api/admin/outcome-categories        AdminOutcomeCategoriesResponse
//   POST   /api/admin/outcome-categories        201 AdminOutcomeCategory  (key, name, color, isSuccess, sortOrder)
//   PATCH  /api/admin/outcome-categories/:id    AdminOutcomeCategory      (name, color, isSuccess, sortOrder, active)
//   GET    /api/admin/statuses                  AdminStatusesResponse
//   PATCH  /api/admin/statuses/:status          AdminStatus               (name)
//   PUT    /api/admin/status-mappings           AdminStatusMapping        { status, campaignId = "*", outcomeCategoryId }
//   DELETE /api/admin/status-mappings/:id       204
//
// Rules: a category key never changes (reports and settings refer to it); categories are
// deactivated, never deleted, and only once no mapping uses them; a mapping is an upsert on
// (status, campaignId), so sending it twice gives one row. Every change writes an audit_log row
// in the same transaction.
import { z } from "zod";
import type {
  AdminOutcomeCategoriesResponse,
  AdminOutcomeCategory,
  AdminStatus,
  AdminStatusesResponse,
  AdminStatusMapping,
} from "@vici/shared";
import { badRequest, conflict, notFound } from "../http/errors";
import type { RouteRegistrar } from "../http/route";
import { parseInput } from "../http/validate";
import { iso } from "../lib/query";
import type { AdminStore, CategoryChange, CategoryRecord, StatusRecord } from "../services/admin-store";

/** "12" -> 12. Digits only (no "1e3", no " 5"). */
const idParams = z.object({ id: z.string().regex(/^[1-9]\d{0,8}$/, "is not an id").transform(Number) });

const STATUS_CODE = /^[A-Za-z0-9_-]{1,20}$/;
const statusParams = z.object({ status: z.string().regex(STATUS_CODE, "is not a status code") });

const categoryKey = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,39}$/, "must be 2-40 lower-case letters, digits or _, starting with a letter");
const label = z.string().trim().min(1, "must not be empty").max(80, "is too long");
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a colour like "#22c55e"').nullable();
const sortOrder = z.int().min(0).max(10_000);

const newCategory = z.strictObject({
  key: categoryKey,
  name: label,
  color: color.default(null),
  isSuccess: z.boolean().default(false),
  sortOrder: sortOrder.default(0),
});

const categoryChange = z
  .strictObject({
    // Named here only to give a clear message.
    key: z.never({ error: "cannot change after the category is created" }).optional(),
    name: label.optional(),
    color: color.optional(),
    isSuccess: z.boolean().optional(),
    sortOrder: sortOrder.optional(),
    active: z.boolean().optional(),
  })
  .refine((change) => Object.keys(change).length > 0, "nothing to change");

const statusChange = z.strictObject({ name: label.nullable() });

const mappingBody = z.strictObject({
  status: z.string().regex(STATUS_CODE, "is not a status code"),
  campaignId: z
    .string()
    .regex(/^(\*|[A-Za-z0-9_-]{1,40})$/, 'must be "*" or a campaign id')
    .default("*"),
  outcomeCategoryId: z.int().positive(),
});

const presentCategory = (category: CategoryRecord): AdminOutcomeCategory => category;

const presentStatus = (status: StatusRecord, callCount: number): AdminStatus => ({
  status: status.status,
  name: status.name,
  firstSeenAt: iso(status.firstSeenAt),
  callCount,
  mappings: status.mappings,
});

const CATEGORY_FIELDS = ["name", "color", "isSuccess", "sortOrder", "active"] as const;

export function adminOutcomeRoutes(r: RouteRegistrar, admin: AdminStore): void {
  r.get("/admin/outcome-categories", "outcomes.manage", async (_req, res) => {
    const categories = await admin.read((db) => db.categories());
    const body: AdminOutcomeCategoriesResponse = { items: categories.map(presentCategory) };
    res.json(body);
  });

  r.post("/admin/outcome-categories", "outcomes.manage", async (req, res, { access }) => {
    const input = parseInput(newCategory, req.body, "body");
    const body = await admin.write(async (db) => {
      if (await db.categoryKeyExists(input.key)) throw conflict("a category with this key already exists");
      const id = await db.createCategory(input);
      await db.audit({
        actorId: access.profile.id,
        action: "outcome_category.create",
        entity: "outcome_category",
        entityId: String(id),
        after: input,
      });
      const created = await db.category(id);
      if (!created) throw new Error("category missing right after it was created");
      return presentCategory(created);
    });
    res.status(201).json(body);
  });

  r.patch("/admin/outcome-categories/:id", "outcomes.manage", async (req, res, { access }) => {
    const { id } = parseInput(idParams, req.params, "params");
    const change = parseInput(categoryChange, req.body, "body");
    const body = await admin.write(async (db) => {
      const category = await db.category(id);
      if (!category) throw notFound("no such category");
      if (change.active === false && category.active && category.mappingCount > 0) {
        throw conflict(
          `this category is used by ${category.mappingCount} status mapping(s); map those statuses to another category first`,
        );
      }
      const changed: CategoryChange = {};
      const before: Record<string, unknown> = {};
      for (const field of CATEGORY_FIELDS) {
        const value = change[field];
        if (value === undefined || value === category[field]) continue;
        Object.assign(changed, { [field]: value });
        before[field] = category[field];
      }
      if (Object.keys(changed).length > 0) {
        await db.updateCategory(id, changed);
        await db.audit({
          actorId: access.profile.id,
          action: "outcome_category.update",
          entity: "outcome_category",
          entityId: String(id),
          before,
          after: changed,
        });
      }
      return presentCategory((await db.category(id))!);
    });
    res.json(body);
  });

  r.get("/admin/statuses", "outcomes.manage", async (_req, res) => {
    const [statuses, counts] = await admin.read((db) => Promise.all([db.statuses(), db.callCounts()]));
    const body: AdminStatusesResponse = { items: statuses.map((s) => presentStatus(s, counts.get(s.status) ?? 0)) };
    res.json(body);
  });

  r.patch("/admin/statuses/:status", "outcomes.manage", async (req, res, { access }) => {
    const { status } = parseInput(statusParams, req.params, "params");
    const { name } = parseInput(statusChange, req.body, "body");
    const body = await admin.write(async (db) => {
      const current = await db.status(status);
      if (!current) throw notFound("no such status");
      if (current.name !== name) {
        await db.renameStatus(status, name);
        await db.audit({
          actorId: access.profile.id,
          action: "vicidial_status.update",
          entity: "vicidial_status",
          entityId: status,
          before: { name: current.name },
          after: { name },
        });
      }
      return presentStatus((await db.status(status))!, await db.callCount(status));
    });
    res.json(body);
  });

  r.put("/admin/status-mappings", "outcomes.manage", async (req, res, { access }) => {
    const { status, campaignId, outcomeCategoryId } = parseInput(mappingBody, req.body, "body");
    const body: AdminStatusMapping = await admin.write(async (db) => {
      // One after another: a transaction runs on one connection.
      const knownStatus = await db.status(status);
      const knownCampaign = campaignId === "*" || (await db.campaignExists(campaignId));
      const category = await db.category(outcomeCategoryId);
      const issues = [
        ...(knownStatus ? [] : [{ path: "body.status", message: "is not a known VICIdial status" }]),
        ...(knownCampaign ? [] : [{ path: "body.campaignId", message: "is not a known campaign" }]),
        ...(!category
          ? [{ path: "body.outcomeCategoryId", message: "is not a category" }]
          : category.active
            ? []
            : [{ path: "body.outcomeCategoryId", message: "is not active" }]),
      ];
      if (issues.length > 0) throw badRequest("invalid body", issues);

      const old = await db.mapping(status, campaignId);
      if (old?.category.id !== outcomeCategoryId) {
        await db.saveMapping(status, campaignId, outcomeCategoryId);
        const saved = (await db.mapping(status, campaignId))!;
        await db.audit({
          actorId: access.profile.id,
          action: "status_mapping.set",
          entity: "status_mapping",
          entityId: String(saved.id),
          before: { status, campaignId, outcomeCategoryId: old?.category.id ?? null },
          after: { status, campaignId, outcomeCategoryId },
        });
        return saved;
      }
      return old;
    });
    res.json(body);
  });

  r.delete("/admin/status-mappings/:id", "outcomes.manage", async (req, res, { access }) => {
    const { id } = parseInput(idParams, req.params, "params");
    await admin.write(async (db) => {
      const mapping = await db.mappingById(id);
      if (!mapping) throw notFound("no such mapping");
      await db.deleteMapping(id);
      await db.audit({
        actorId: access.profile.id,
        action: "status_mapping.delete",
        entity: "status_mapping",
        entityId: String(id),
        before: { status: mapping.status, campaignId: mapping.campaignId, outcomeCategoryId: mapping.category.id },
      });
    });
    res.status(204).end();
  });
}
