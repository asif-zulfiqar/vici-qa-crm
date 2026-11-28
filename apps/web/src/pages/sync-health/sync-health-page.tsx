// Sync health (R23): one row per worker job (last run, status, rows, error, notes, late flag)
// the disposition check and today's live floor gaps (Task 05), and the list of recent runs. Errors and notes are already cleaned by the worker (no
// secrets, no phone numbers). Refreshed every minute.
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { SyncJobHealth, SyncRun, SyncRunsResponse } from "@vici/shared";
import { FlagBadge, RunStatusBadge } from "@/components/badges";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { FilterItem } from "@/components/filter-bar";
import { OptionSelect } from "@/components/option-select";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/page-state";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { TimeCell } from "@/components/time-cell";
import { useFilters } from "@/hooks/use-filters";
import { useNow } from "@/hooks/use-now";
import { useSyncHealth } from "@/hooks/use-sync-health";
import { api } from "@/lib/api";
import type { Column } from "@/lib/columns";
import { pageInfo, parsePage } from "@/lib/paging";
import { formatAgo, formatInterval, runDurationSec, SYNC_RUN_STATUSES, syncProblems } from "@/lib/sync";
import { formatLength, formatStamp } from "@/lib/time";
import { choiceParam, textParam } from "@/lib/url-params";
import { DispoCheckSection, SnapshotGapsSection } from "./dispo-check";

const RUNS_PAGE_SIZE = 50;

/** Long error or notes text: shown cut to a few lines, full text on hover. */
function LongText({ text, tone }: { text: string | null; tone?: "error" }) {
  if (!text) return <span className="text-muted-foreground">—</span>;
  return (
    <span title={text} className={`line-clamp-2 max-w-80 text-xs break-words ${tone === "error" ? "text-destructive" : ""}`}>
      {text}
    </span>
  );
}

export function SyncHealthPage() {
  const now = useNow(30_000).getTime();
  const health = useSyncHealth();
  const { params, setPageParams } = useFilters();
  const job = textParam(params, "job");
  const status = choiceParam(params, "status", SYNC_RUN_STATUSES);
  const page = parsePage(params.get("page"));

  const runsQuery = { job, status, page, pageSize: RUNS_PAGE_SIZE };
  const runs = useQuery({
    queryKey: ["sync", "runs", runsQuery],
    queryFn: ({ signal }) => api.get<SyncRunsResponse>("/sync/runs", { query: runsQuery, signal }),
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });

  const jobColumns = useMemo<Column<SyncJobHealth>[]>(
    () => [
      { id: "job", header: "Job", cell: (j) => <span className="font-medium">{j.job}</span>, exportValue: (j) => j.job },
      { id: "every", header: "Every", cell: (j) => formatInterval(j.intervalMs), exportValue: (j) => formatInterval(j.intervalMs) },
      {
        id: "lastRun",
        header: "Last run",
        cell: (j) =>
          j.lastRun ? (
            <div className="leading-tight">
              <TimeCell value={j.lastRun.startedAt} withSeconds />
              <div className="text-xs text-muted-foreground">{formatAgo(j.lastRun.startedAt, now)}</div>
            </div>
          ) : (
            <span className="text-muted-foreground">never</span>
          ),
        exportValue: (j) => (j.lastRun ? formatStamp(j.lastRun.startedAt) : "never"),
      },
      {
        id: "status",
        header: "Status",
        cell: (j) => (j.lastRun ? <RunStatusBadge status={j.lastRun.status} /> : "—"),
        exportValue: (j) => j.lastRun?.status ?? "",
      },
      {
        id: "rows",
        header: "Rows",
        align: "right",
        cell: (j) => j.lastRun?.rowsWritten.toLocaleString("en-US") ?? "—",
        exportValue: (j) => j.lastRun?.rowsWritten ?? null,
      },
      {
        id: "lastSuccess",
        header: "Last success",
        cell: (j) =>
          j.lastSuccessAt ? (
            <span title={formatStamp(j.lastSuccessAt)}>{formatAgo(j.lastSuccessAt, now)}</span>
          ) : (
            <span className="text-muted-foreground">never</span>
          ),
        exportValue: (j) => (j.lastSuccessAt ? formatStamp(j.lastSuccessAt) : "never"),
      },
      {
        id: "late",
        header: "Late",
        cell: (j) =>
          j.late ? (
            <FlagBadge tone="dead" title="No success for more than 3 intervals">
              late
            </FlagBadge>
          ) : (
            <span className="text-muted-foreground">no</span>
          ),
        exportValue: (j) => (j.late ? "late" : "no"),
      },
      {
        id: "error",
        header: "Error",
        cell: (j) => <LongText text={j.lastRun?.error ?? null} tone="error" />,
        exportValue: (j) => j.lastRun?.error ?? "",
      },
      { id: "notes", header: "Notes", cell: (j) => <LongText text={j.lastRun?.notes ?? null} />, exportValue: (j) => j.lastRun?.notes ?? "" },
    ],
    [now],
  );

  const runColumns: Column<SyncRun>[] = [
    { id: "started", header: "Started", cell: (r) => <TimeCell value={r.startedAt} withSeconds />, exportValue: (r) => formatStamp(r.startedAt) },
    { id: "job", header: "Job", cell: (r) => r.job, exportValue: (r) => r.job },
    { id: "status", header: "Status", cell: (r) => <RunStatusBadge status={r.status} />, exportValue: (r) => r.status },
    {
      id: "took",
      header: "Took",
      align: "right",
      cell: (r) => formatLength(runDurationSec(r)),
      exportValue: (r) => (runDurationSec(r) === null ? "" : formatLength(runDurationSec(r))),
    },
    {
      id: "rows",
      header: "Rows",
      align: "right",
      cell: (r) => r.rowsWritten.toLocaleString("en-US"),
      exportValue: (r) => r.rowsWritten,
    },
    { id: "error", header: "Error", cell: (r) => <LongText text={r.error} tone="error" />, exportValue: (r) => r.error ?? "" },
    { id: "notes", header: "Notes", cell: (r) => <LongText text={r.notes} />, exportValue: (r) => r.notes ?? "" },
  ];

  const jobs = health.data?.jobs;
  const problems = health.data ? syncProblems(health.data) : [];
  const jobOptions = (jobs ?? []).map((j) => ({ value: j.job, label: j.job }));
  const runsInfo = runs.data ? pageInfo(runs.data.page, runs.data.pageSize, runs.data.total) : null;
  const runsSubtitle = [
    job ? `Job ${job}` : "All jobs",
    status ? `Status ${status}` : "Any status",
    runs.data && runsInfo ? `Page ${runs.data.page} of ${runsInfo.pageCount}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="grid gap-8">
      <section>
        <PageHeader
          title="Sync health"
          description={
            health.data
              ? problems.length === 0
                ? "Every job ran on time. Refreshes every minute."
                : `${problems.length} job${problems.length === 1 ? " needs" : "s need"} attention. Refreshes every minute.`
              : "How the worker's sync jobs are doing"
          }
          actions={
            <ExportButtons
              title="Sync health"
              fileBase="sync-health"
              columns={jobColumns}
              rows={jobs}
              subtitle={health.data ? `As of ${formatStamp(health.data.asOf)}` : ""}
            />
          }
        />
        {health.isError && (
          <div className="mb-4">
            <ErrorState error={health.error} title="Could not load sync health" onRetry={() => void health.refetch()} />
          </div>
        )}
        {!(health.isError && !jobs) && (
          <DataTable
            columns={jobColumns}
            rows={jobs}
            rowKey={(j) => j.job}
            isLoading={health.isPending}
            rowClassName={(j) => (j.late || j.lastRun?.status === "failed" ? "bg-rose-50/60 dark:bg-rose-950/20" : undefined)}
            empty="No jobs."
            caption="Sync jobs"
          />
        )}
      </section>

      {health.data && (
        <>
          <DispoCheckSection health={health.data} />
          <SnapshotGapsSection health={health.data} />
        </>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <h2 className="mr-2 text-base font-semibold">Recent runs</h2>
            <FilterItem label="Job">
              <OptionSelect ariaLabel="Job" allLabel="All jobs" value={job} onChange={(v) => setPageParams({ job: v })} options={jobOptions} />
            </FilterItem>
            <FilterItem label="Status">
              <OptionSelect
                ariaLabel="Run status"
                allLabel="Any status"
                value={status}
                onChange={(v) => setPageParams({ status: v })}
                options={SYNC_RUN_STATUSES.map((s) => ({ value: s, label: s }))}
              />
            </FilterItem>
          </div>
          <ExportButtons
            title="Sync runs"
            fileBase="sync-runs"
            columns={runColumns}
            rows={runs.data?.items}
            subtitle={runsSubtitle}
            csv={{ path: "/sync/runs", query: { job, status } }}
          />
        </div>
        {runs.isError && (
          <div className="mb-4">
            <ErrorState error={runs.error} title="Could not load the runs" onRetry={() => void runs.refetch()} />
          </div>
        )}
        {!(runs.isError && !runs.data) && (
          <>
            <DataTable
              columns={runColumns}
              rows={runs.data?.items}
              rowKey={(r) => String(r.id)}
              isLoading={runs.isPending}
              empty={
                runsInfo?.pastEnd ? (
                  <span>
                    This page is after the last page.{" "}
                    <Button variant="link" className="h-auto p-0" onClick={() => setPageParams({ page: null })}>
                      Go to the first page
                    </Button>
                  </span>
                ) : (
                  "No runs for these filters."
                )
              }
              caption="Recent sync runs"
            />
            {runs.data && runs.data.total > 0 && (
              <Pagination
                page={runs.data.page}
                pageSize={RUNS_PAGE_SIZE}
                total={runs.data.total}
                onPageChange={(p) => setPageParams({ page: p }, { keepPage: true })}
              />
            )}
          </>
        )}
      </section>
    </div>
  );
}
