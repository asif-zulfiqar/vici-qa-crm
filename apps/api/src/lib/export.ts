// `format=csv` on the list and metrics routes (Task 05): a CSV file instead of JSON, only with
// reports.export (403 without). Any other format -> 400. Masking is the same as in JSON, because
// the CSV is built from the same presented rows.
import type { Request } from "express";
import type { Access } from "@vici/db";
import { badRequest, forbidden } from "../http/errors";

/** True when the request asks for CSV and may have it; throws 403 / 400 otherwise. */
export function wantsCsv(req: Request, access: Access): boolean {
  const format = req.query.format;
  if (format === undefined || format === "json") return false;
  if (format !== "csv") throw badRequest("invalid query", [{ path: "query.format", message: 'must be "json" or "csv"' }]);
  if (!access.permissions.has("reports.export")) throw forbidden("exporting needs the reports.export permission");
  return true;
}
