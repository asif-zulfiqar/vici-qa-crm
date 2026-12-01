// Table density: "comfortable" (default) or "compact" (more rows on a screen, e.g. a TV).
// One choice for every table, kept in this browser.
import { createStoredChoice } from "./stored-choice";

export type Density = "comfortable" | "compact";

export const DENSITY_STORAGE_KEY = "vici-qa-crm.density";

export function parseDensity(raw: string | null): Density {
  return raw === "compact" ? "compact" : "comfortable";
}

export const tableDensity = createStoredChoice(DENSITY_STORAGE_KEY, parseDensity);
