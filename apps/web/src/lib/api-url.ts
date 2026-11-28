// Builds the URL of an API request. Pure (no browser or Supabase), so it is easy to test.

/** Query values; empty ones (undefined, null, "") are left out of the URL. */
export type QueryValue = string | number | boolean | null | undefined;

/** "/calls" + { page: 2, agent: "" } -> "/api/calls?page=2" */
export function buildApiUrl(path: string, query?: Record<string, QueryValue>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return `/api${path}${qs ? `?${qs}` : ""}`;
}

/** True for a "text/csv" answer (with or without a charset). */
export function isCsvResponse(contentType: string | null): boolean {
  return (contentType ?? "").split(";")[0]!.trim().toLowerCase() === "text/csv";
}

/**
 * The file name in a Content-Disposition header ('attachment; filename="calls-2026-11-25.csv"'),
 * kept to safe characters. null when there is none.
 */
export function fileNameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(header);
  const plain = /filename\s*=\s*("([^"]*)"|[^;]+)/i.exec(header);
  let name = star?.[1]?.trim() ?? plain?.[2] ?? plain?.[1]?.trim() ?? "";
  if (star) {
    try {
      name = decodeURIComponent(name.replace(/^"|"$/g, ""));
    } catch {
      return null;
    }
  }
  const safe = name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[.-]+/, "").slice(0, 120);
  return safe ? safe : null;
}
