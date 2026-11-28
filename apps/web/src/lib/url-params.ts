// Small helpers for page-specific URL query values (calls filters, paging, the open call).
// Pure, tested.

/** Values for patchParams: "" or null removes the key. */
export type ParamPatch = Record<string, string | number | null | undefined>;

/**
 * A copy of `params` with `patch` applied. Unless the patch sets `page` itself, `page` is
 * removed: a new filter starts at page 1.
 */
export function patchParams(params: URLSearchParams, patch: ParamPatch, options: { keepPage?: boolean } = {}): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const [key, raw] of Object.entries(patch)) {
    const value = raw === null || raw === undefined ? "" : String(raw).trim();
    if (value === "") next.delete(key);
    else next.set(key, value);
  }
  if (!options.keepPage && !("page" in patch)) next.delete("page");
  return next;
}

/** A short text value from the URL (trimmed, at most 64 characters), "" when missing. */
export function textParam(params: URLSearchParams, key: string): string {
  return (params.get(key) ?? "").trim().slice(0, 64);
}

/** A whole number from the URL within [min, max], else undefined. */
export function intParam(params: URLSearchParams, key: string, min: number, max: number): number | undefined {
  const raw = params.get(key);
  if (raw === null || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
}

/** One of `allowed`, else "". */
export function choiceParam<T extends string>(params: URLSearchParams, key: string, allowed: readonly T[]): T | "" {
  const raw = params.get(key) ?? "";
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : "";
}

/** The same rule as the API's recording id check: letters, digits, _ and -, at most 40. */
export function isRecordingId(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(value);
}
