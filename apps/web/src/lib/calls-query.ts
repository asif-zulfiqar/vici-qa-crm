// The calls page's own URL values (status, outcome, min length, has status, page, open call)
// and the query it sends to GET /api/calls. Pure, tested.
import type { QueryValue } from "./api-url";
import { filtersToApiQuery, type Filters } from "./filters";
import { choiceParam, intParam, isRecordingId, textParam } from "./url-params";
import { parsePage } from "./paging";

export const CALLS_PAGE_SIZE = 50;

/** Same limit as the API (one day in seconds). */
export const MAX_MIN_LENGTH_SEC = 86_400;

export const HAS_STATUS = ["yes", "no"] as const;

/** The global filters the calls page uses. */
export const CALLS_FILTER_FIELDS = ["dates", "agent", "team", "campaign"] as const;

/** Keys of the calls page's own filters (cleared by Reset). */
export const CALLS_EXTRA_KEYS = ["status", "outcome", "minLengthSec", "hasStatus"] as const;

export type CallsPageParams = {
  /** VICIdial status code, e.g. NI. */
  status: string;
  /** Outcome category key. */
  outcome: string;
  /** Minimum recording length in seconds. */
  minLengthSec: number | undefined;
  hasStatus: (typeof HAS_STATUS)[number] | "";
  page: number;
  /** The call open in the drawer. */
  call: string | null;
};

export function parseCallsParams(params: URLSearchParams): CallsPageParams {
  const call = params.get("call");
  return {
    status: textParam(params, "status"),
    outcome: textParam(params, "outcome"),
    minLengthSec: intParam(params, "minLengthSec", 0, MAX_MIN_LENGTH_SEC),
    hasStatus: choiceParam(params, "hasStatus", HAS_STATUS),
    page: parsePage(params.get("page")),
    call: isRecordingId(call) ? call : null,
  };
}

export function callsApiQuery(filters: Filters, p: CallsPageParams): Record<string, QueryValue> {
  return {
    ...filtersToApiQuery(filters, CALLS_FILTER_FIELDS),
    status: p.status,
    outcome: p.outcome,
    minLengthSec: p.minLengthSec,
    hasStatus: p.hasStatus,
    page: p.page,
    pageSize: CALLS_PAGE_SIZE,
  };
}

/** The page's own filters in words, for the export line. */
export function describeCallsExtras(p: CallsPageParams, outcomeName?: string): string[] {
  const parts: string[] = [];
  if (p.status) parts.push(`Status ${p.status}`);
  if (p.outcome) parts.push(`Outcome ${outcomeName ?? p.outcome}`);
  if (p.minLengthSec !== undefined) parts.push(`Min length ${p.minLengthSec} s`);
  if (p.hasStatus === "yes") parts.push("With a status");
  if (p.hasStatus === "no") parts.push("Without a status yet");
  return parts;
}

/**
 * The outcome dropdown: active categories first (in the API's order), then inactive ones marked
 * "(inactive)". A key from the URL that is not in the list still shows (OptionSelect keeps it).
 */
export function outcomeFilterOptions(items: readonly { key: string; name: string; active: boolean }[]): { value: string; label: string }[] {
  return [...items.filter((c) => c.active), ...items.filter((c) => !c.active)].map((c) => ({
    value: c.key,
    label: c.active ? c.name : `${c.name} (inactive)`,
  }));
}

/** The calls CSV export: the same filters, without paging (the API sends every row). */
export function callsCsvQuery(filters: Filters, p: CallsPageParams): Record<string, QueryValue> {
  const query = callsApiQuery(filters, p);
  delete query.page;
  delete query.pageSize;
  return query;
}
