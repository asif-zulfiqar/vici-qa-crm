// The business outcome categories for filters and legends (GET /api/outcome-categories,
// calls.view). Inactive ones are included: old calls can still have them.
import { useQuery } from "@tanstack/react-query";
import type { OutcomeCategoriesResponse } from "@vici/shared";
import { api } from "@/lib/api";

export const OUTCOME_OPTIONS_KEY = ["outcome-categories"] as const;

export function useOutcomeOptions(enabled = true) {
  return useQuery({
    queryKey: OUTCOME_OPTIONS_KEY,
    queryFn: ({ signal }) => api.get<OutcomeCategoriesResponse>("/outcome-categories", { signal }),
    enabled,
    staleTime: 5 * 60_000,
  });
}
