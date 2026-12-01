// Calls (R7): every call with its recording, newest first, 50 per page.
// Filters: the global ones (days, agent, team, campaign) and this page's own (status, outcome,
// minimum length, has status). Play opens a small player at the bottom; a row opens the
// detail drawer. Everything is in the URL, so a link keeps the view (and the open call).
import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { CallItem, CallsResponse } from "@vici/shared";
import { X } from "lucide-react";
import { CallPlayer } from "@/components/call-player";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { CommitInput, FilterBar, FilterItem } from "@/components/filter-bar";
import { OptionSelect } from "@/components/option-select";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/page-state";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { useCan } from "@/hooks/use-can";
import { useFilters } from "@/hooks/use-filters";
import { useOutcomeOptions } from "@/hooks/use-outcome-options";
import { api } from "@/lib/api";
import {
  CALLS_EXTRA_KEYS,
  CALLS_FILTER_FIELDS,
  CALLS_PAGE_SIZE,
  callsApiQuery,
  callsCsvQuery,
  describeCallsExtras,
  MAX_MIN_LENGTH_SEC,
  outcomeFilterOptions,
  parseCallsParams,
} from "@/lib/calls-query";
import { describeFilters, rangeError } from "@/lib/filters";
import { pageInfo } from "@/lib/paging";
import { formatEtPkt } from "@/lib/time";
import { callColumns } from "./call-columns";
import { CallDetailSheet } from "./call-detail-sheet";

/** "60", "60.4" -> 60; "" -> remove; anything else -> remove. Kept within the API's limit. */
function minLengthPatch(value: string): string | null {
  if (value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return String(Math.min(MAX_MIN_LENGTH_SEC, Math.max(0, Math.round(n))));
}

export function CallsPage() {
  const { filters, params, setPageParams } = useFilters();
  const p = useMemo(() => parseCallsParams(params), [params]);
  const canListen = useCan("calls.listen");
  const [playing, setPlaying] = useState<CallItem | null>(null);
  const outcomes = useOutcomeOptions();
  const outcomeOptions = useMemo(() => outcomeFilterOptions(outcomes.data?.items ?? []), [outcomes.data]);

  const problem = rangeError(filters);
  const apiQuery = callsApiQuery(filters, p);
  const query = useQuery({
    queryKey: ["calls", apiQuery],
    queryFn: ({ signal }) => api.get<CallsResponse>("/calls", { query: apiQuery, signal }),
    enabled: problem === null,
    // While the next page loads, keep the current rows on screen (no jumping table).
    placeholderData: keepPreviousData,
  });

  const openCall = (recordingId: string) => setPageParams({ call: recordingId }, { keepPage: true });
  const columns = callColumns({
    canListen,
    playingId: playing?.recordingId ?? null,
    onPlay: setPlaying,
    onOpen: (c) => openCall(c.recordingId),
  });

  const data = query.data;
  const info = data ? pageInfo(data.page, data.pageSize, data.total) : null;
  const subtitle = describeFilters(filters, CALLS_FILTER_FIELDS, [
    ...describeCallsExtras(p, outcomes.data?.items.find((c) => c.key === p.outcome)?.name),
    data && info ? `Page ${data.page} of ${info.pageCount} (${data.items.length} of ${data.total} calls)` : null,
  ]);

  return (
    <div>
      <PageHeader
        title="Calls"
        description={
          data
            ? `${data.total.toLocaleString("en-US")} calls${query.isFetching ? " · updating…" : ""}`
            : "Every call with its recording"
        }
        actions={
          <ExportButtons
            title="Calls"
            fileBase="calls"
            columns={columns}
            rows={data?.items}
            subtitle={subtitle}
            range={filters}
            csv={{ path: "/calls", query: callsCsvQuery(filters, p) }}
          />
        }
      />

      <FilterBar fields={CALLS_FILTER_FIELDS} extraKeys={CALLS_EXTRA_KEYS}>
        <FilterItem label="Status">
          <CommitInput
            ariaLabel="VICIdial status"
            placeholder="e.g. NI"
            className="w-24"
            value={p.status}
            onCommit={(status) => setPageParams({ status })}
          />
        </FilterItem>
        <FilterItem label="Outcome">
          <OptionSelect
            ariaLabel="Outcome category"
            allLabel="All outcomes"
            value={p.outcome}
            onChange={(outcome) => setPageParams({ outcome })}
            options={outcomeOptions}
          />
        </FilterItem>
        <FilterItem label="Min length (s)">
          <CommitInput
            type="number"
            ariaLabel="Minimum recording length in seconds"
            placeholder="0"
            className="w-24"
            value={p.minLengthSec === undefined ? "" : String(p.minLengthSec)}
            onCommit={(value) => setPageParams({ minLengthSec: minLengthPatch(value) })}
          />
        </FilterItem>
        <FilterItem label="Disposition">
          <OptionSelect
            ariaLabel="Has a status"
            allLabel="Any"
            value={p.hasStatus}
            onChange={(hasStatus) => setPageParams({ hasStatus })}
            options={[
              { value: "yes", label: "Has a status" },
              { value: "no", label: "Not found yet" },
            ]}
          />
        </FilterItem>
      </FilterBar>

      {query.isError && (
        <div className="mb-4">
          <ErrorState error={query.error} title="Could not load the calls" onRetry={() => void query.refetch()} />
        </div>
      )}

      {problem === null && !(query.isError && !data) && (
        <>
          <DataTable
            columns={columns}
            rows={data?.items}
            rowKey={(c) => c.recordingId}
            isLoading={query.isPending}
            empty={
              info?.pastEnd ? (
                <span>
                  This page is after the last page.{" "}
                  <Button variant="link" className="h-auto p-0" onClick={() => setPageParams({ page: null })}>
                    Go to the first page
                  </Button>
                </span>
              ) : (
                "No calls for these filters."
              )
            }
            onRowClick={(c) => openCall(c.recordingId)}
            isSelected={(c) => c.recordingId === p.call}
            caption="Calls"
          />
          {data && data.total > 0 && (
            <Pagination
              page={data.page}
              pageSize={CALLS_PAGE_SIZE}
              total={data.total}
              onPageChange={(page) => setPageParams({ page }, { keepPage: true })}
            />
          )}
        </>
      )}

      {playing && (
        // Sticks to the bottom of the screen inside the page (beside the menu, however wide it is).
        <div
          role="region"
          aria-label="Recording player"
          className="sticky bottom-3 z-30 mt-4 rounded-xl border bg-background/95 px-3 py-2.5 shadow-lg backdrop-blur supports-backdrop-filter:bg-background/85 sm:px-4"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="min-w-0 flex-1 text-sm leading-tight sm:max-w-64 sm:flex-none">
              <div className="font-medium">
                Agent {playing.vicidialUser} · <span className="tabular-nums">{playing.phone ?? "no phone"}</span>
              </div>
              <div className="text-xs text-muted-foreground tabular-nums">{formatEtPkt(playing.startedAt)}</div>
            </div>
            <CallPlayer
              key={playing.recordingId}
              recordingId={playing.recordingId}
              durationSec={playing.durationSec}
              autoStart
              className="order-last basis-full sm:order-none sm:min-w-72 sm:flex-1 sm:basis-auto"
            />
            <Button variant="ghost" size="icon-sm" aria-label="Close the player" onClick={() => setPlaying(null)}>
              <X />
            </Button>
          </div>
        </div>
      )}

      <CallDetailSheet
        recordingId={p.call}
        onClose={() => setPageParams({ call: null }, { keepPage: true })}
        onOpenCall={openCall}
      />
    </div>
  );
}
