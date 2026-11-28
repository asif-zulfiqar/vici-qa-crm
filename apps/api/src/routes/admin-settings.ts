// Admin: app settings (R22). Every route needs settings.manage.
//   GET /api/admin/settings        AdminSettingsResponse: every registry key, with its value
//                                  (or the default), default and description
//   PUT /api/admin/settings/:key   AdminSetting   body { value }
// Only keys of the registry in @vici/shared (settings.ts): unknown key -> 404, invalid value
// -> 400 with the problems listed. A change writes an audit_log row in the same transaction.
import { isDeepStrictEqual } from "node:util";
import type { Request } from "express";
import { z } from "zod";
import {
  isSettingKey,
  parseSetting,
  SETTING_KEYS,
  SETTINGS,
  settingValue,
  type AdminSetting,
  type AdminSettingsResponse,
  type SettingKey,
} from "@vici/shared";
import { badRequest, notFound } from "../http/errors";
import type { RouteRegistrar } from "../http/route";
import { issuesOf, parseInput } from "../http/validate";
import { isoOrNull } from "../lib/query";
import type { AdminStore, SettingRecord } from "../services/admin-store";

const keyParams = z.object({ key: z.string().max(100) });
/** z.json(): any JSON value, but the field must be there. */
const settingBody = z.strictObject({ value: z.json() });

function presentSetting(req: Request, key: SettingKey, stored: SettingRecord | undefined): AdminSetting {
  const { value, isDefault, storedIsInvalid } = settingValue(key, stored?.value);
  // A value saved before the schema changed: use the default and say so in the log.
  if (storedIsInvalid) req.log.warn({ settingKey: key }, "stored setting is no longer valid, using its default");
  return {
    key,
    description: SETTINGS[key].description,
    value,
    defaultValue: structuredClone(SETTINGS[key].defaultValue),
    isDefault,
    updatedAt: isoOrNull(stored?.updatedAt ?? null),
    updatedBy: stored?.updatedBy ?? null,
  } as AdminSetting;
}

export function adminSettingRoutes(r: RouteRegistrar, admin: AdminStore): void {
  r.get("/admin/settings", "settings.manage", async (req, res) => {
    const rows = new Map((await admin.read((db) => db.settings())).map((row) => [row.key, row]));
    const body: AdminSettingsResponse = { items: SETTING_KEYS.map((key) => presentSetting(req, key, rows.get(key))) };
    res.json(body);
  });

  r.put("/admin/settings/:key", "settings.manage", async (req, res, { access }) => {
    const { key } = parseInput(keyParams, req.params, "params");
    if (!isSettingKey(key)) throw notFound("no such setting");
    const { value: raw } = parseInput(settingBody, req.body, "body");
    const parsed = parseSetting(key, raw);
    if (!parsed.success) throw badRequest("invalid body", issuesOf(parsed.error, "body.value"));

    const body = await admin.write(async (db) => {
      const old = await db.setting(key);
      if (!old || !isDeepStrictEqual(old.value, parsed.value)) {
        await db.saveSetting(key, parsed.value, access.profile.id);
        await db.audit({
          actorId: access.profile.id,
          action: "setting.update",
          entity: "setting",
          entityId: key,
          before: old?.value ?? null,
          after: parsed.value,
        });
      }
      return presentSetting(req, key, (await db.setting(key)) ?? undefined);
    });
    res.json(body);
  });
}
