// Outcome categories for filters and legends (the Calls page's outcome dropdown).
//   GET /api/outcome-categories   OutcomeCategoriesResponse (calls.view)
// A light, read-only list for every user who sees calls; editing is /api/admin/outcome-categories
// (outcomes.manage). Inactive categories are included: old calls can still have one.
import type { OutcomeCategoriesResponse } from "@vici/shared";
import type { RouteRegistrar } from "../http/route";
import type { DataDeps } from "./data-deps";

export function outcomeCategoryRoutes(r: RouteRegistrar, { store }: DataDeps): void {
  r.get("/outcome-categories", "calls.view", async (_req, res) => {
    const body: OutcomeCategoriesResponse = { items: await store.outcomeCategories() };
    res.json(body);
  });
}
