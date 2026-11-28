// One metrics route (GET /api/metrics/...) for the current filters: the range check, the API
// query (also used for the CSV export) and the TanStack query. While new filters load, the old
// rows stay on screen (no jumping tables or charts).
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { QueryValue } from "@/lib/api-url";
import { filtersToApiQuery, rangeError, type FilterField } from "@/lib/filters";
import { metricsRangeError } from "@/lib/metrics";
import { useFilters } from "./use-filters";

export function useMetrics<T>(
  path: string,
  fields: readonly FilterField[],
  options: { enabled?: boolean; extra?: Record<string, QueryValue> } = {},
) {
  const { filters } = useFilters();
  const problem = fields.includes("period") ? metricsRangeError(filters) : rangeError(filters);
  const apiQuery: Record<string, QueryValue> = { ...filtersToApiQuery(filters, fields), ...options.extra };
  const query = useQuery({
    queryKey: ["metrics", path, apiQuery],
    queryFn: ({ signal }) => api.get<T>(path, { query: apiQuery, signal }),
    enabled: problem === null && (options.enabled ?? true),
    placeholderData: keepPreviousData,
  });
  return { filters, problem, apiQuery, query };
}
