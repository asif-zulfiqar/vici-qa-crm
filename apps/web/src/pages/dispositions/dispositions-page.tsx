// Dispositions (Task 05, calls.view): calls per VICIdial status and per business outcome
// category, per agent per bucket, and the time agents spent in DISPO (from the live floor
// readings). GET /api/metrics/dispositions. Two ranked charts over the whole range, then the
// outcome table and the status table (one column per outcome / status).
import { useMemo } from "react";
import type { DispositionValues, MetricsDispositionsResponse } from "@vici/shared";
import { AgentLink } from "@/components/agent-link";
import { OutcomeBadge } from "@/components/badges";
import { ChartCard } from "@/components/charts/chart-card";
import { RankedBars } from "@/components/charts/ranked-bars";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { FilterBar } from "@/components/filter-bar";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/page-state";
import { agentLabel } from "@/hooks/use-agents";
import { useMetrics } from "@/hooks/use-metrics";
import type { Column } from "@/lib/columns";
import { describeFilters, type FilterField } from "@/lib/filters";
import { bucketDay, bucketHeader, formatBucket } from "@/lib/metrics";
import {
  callsOfOutcome,
  callsOfStatus,
  rankOutcomes,
  rankStatuses,
  withBucketTotals,
  type BucketRow,
  type RankedCount,
} from "@/lib/pivot";
import { formatDuration } from "@/lib/time";

const FIELDS: readonly FilterField[] = ["dates", "period", "agent", "team", "campaign"];

type Row = BucketRow<DispositionValues>;

const count = (n: number) => (n === 0 ? <span className="text-muted-foreground">—</span> : n.toLocaleString("en-US"));

function baseColumns(period: MetricsDispositionsResponse["period"]): Column<Row>[] {
  return [
    {
      id: "bucket",
      header: bucketHeader(period),
      cell: (r) => <span className="whitespace-nowrap">{formatBucket(r.bucket, period)}</span>,
      exportValue: (r) => formatBucket(r.bucket, period),
    },
    {
      id: "agent",
      header: "Agent",
      cell: (r) => (r.kind === "total" ? "Total" : <AgentLink agent={r} day={bucketDay(r.bucket, period)} />),
      exportValue: (r) => (r.kind === "total" ? "Total" : agentLabel(r)),
    },
    { id: "calls", header: "Calls", align: "right", cell: (r) => r.calls.toLocaleString("en-US"), exportValue: (r) => r.calls },
    {
      id: "dispo",
      header: "Time in DISPO",
      align: "right",
      cell: (r) => formatDuration(r.dispoSec),
      exportValue: (r) => formatDuration(r.dispoSec),
    },
  ];
}

function outcomeHeader(o: RankedCount) {
  return o.outcome === null ? "Not mapped" : o.label;
}

export function DispositionsPage() {
  const { filters, apiQuery, problem, query } = useMetrics<MetricsDispositionsResponse>("/metrics/dispositions", FIELDS);
  const data = query.data;
  const period = data?.period ?? filters.period;
  const rows = useMemo(() => (data ? withBucketTotals(data.rows, data.totals) : undefined), [data]);
  const totals = data?.totals;
  const outcomes = useMemo(() => rankOutcomes((totals ?? []).map((t) => t.byOutcome)), [totals]);
  const statuses = useMemo(() => rankStatuses((totals ?? []).map((t) => t.byStatus)), [totals]);

  const outcomeColumns = useMemo<Column<Row>[]>(
    () => [
      ...baseColumns(period),
      ...outcomes.map(
        (o): Column<Row> => ({
          id: `outcome-${o.key}`,
          header: outcomeHeader(o),
          align: "right",
          cell: (r) => count(callsOfOutcome(r.byOutcome, o.key)),
          exportValue: (r) => callsOfOutcome(r.byOutcome, o.key),
        }),
      ),
    ],
    [outcomes, period],
  );
  const statusColumns = useMemo<Column<Row>[]>(
    () => [
      ...baseColumns(period).filter((c) => c.id !== "dispo"),
      ...statuses.map(
        (s): Column<Row> => ({
          id: `status-${s.key}`,
          header: s.key === "__none__" ? "No status" : s.key,
          align: "right",
          cell: (r) => count(callsOfStatus(r.byStatus, s.key)),
          exportValue: (r) => callsOfStatus(r.byStatus, s.key),
        }),
      ),
    ],
    [statuses, period],
  );

  const updating = query.isFetching && Boolean(data);
  const subtitle = describeFilters(filters, FIELDS);
  const rowClass = (r: Row) => (r.kind === "total" ? "bg-muted/50 font-medium hover:bg-muted/50" : undefined);
  const rowKey = (r: Row) => `${r.bucket}|${r.kind}|${r.vicidialUser}`;
  const show = problem === null && !(query.isError && !data);

  return (
    <div className="grid gap-6">
      <div>
        <PageHeader
          title="Dispositions"
          description={
            <>
              Calls per outcome category and per VICIdial status, and time in DISPO (from the live floor readings).
              {updating && " · updating…"}
            </>
          }
          actions={
            <ExportButtons
              title="Calls per outcome"
              fileBase="dispositions"
              columns={outcomeColumns}
              rows={rows}
              subtitle={subtitle}
              range={filters}
              csv={{ path: "/metrics/dispositions", query: apiQuery }}
            />
          }
        />
        <FilterBar fields={FIELDS} />
        {query.isError && (
          <ErrorState error={query.error} title="Could not load the dispositions" onRetry={() => void query.refetch()} />
        )}
      </div>

      {show && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title="Calls per outcome"
              description="Business outcomes (Statuses page mapping), whole range."
              isEmpty={Boolean(data) && outcomes.length === 0}
              emptyText="No calls for these filters."
              updating={updating}
            >
              <RankedBars
                data={outcomes.map((o) => ({ key: o.key, label: o.label, value: o.calls }))}
                valueLabel="calls"
                formatValue={(v) => v.toLocaleString("en-US")}
              />
            </ChartCard>
            <ChartCard
              title="Calls per VICIdial status"
              description="Raw dispositions, whole range."
              isEmpty={Boolean(data) && statuses.length === 0}
              emptyText="No calls for these filters."
              updating={updating}
            >
              <RankedBars
                data={statuses.map((s) => ({ key: s.key, label: s.label, value: s.calls }))}
                valueLabel="calls"
                formatValue={(v) => v.toLocaleString("en-US")}
                labelWidth={160}
              />
            </ChartCard>
          </div>

          {outcomes.some((o) => o.outcome) && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>Outcome categories:</span>
              {outcomes.map((o) => (o.outcome ? <OutcomeBadge key={o.key} outcome={o.outcome} /> : null))}
            </div>
          )}

          <section className="grid gap-2">
            <h2 className="text-base font-semibold">Calls per outcome</h2>
            <DataTable
              columns={outcomeColumns}
              rows={rows}
              rowKey={rowKey}
              rowClassName={rowClass}
              isLoading={query.isPending}
              empty="No calls for these filters."
              caption="Calls per outcome category per agent, and time in DISPO"
            />
          </section>

          <section className="grid gap-2">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="text-base font-semibold">Calls per VICIdial status</h2>
              <ExportButtons
                title="Calls per VICIdial status"
                fileBase="dispositions-status"
                columns={statusColumns}
                rows={rows}
                subtitle={subtitle}
                range={filters}
              />
            </div>
            <DataTable
              columns={statusColumns}
              rows={rows}
              rowKey={rowKey}
              rowClassName={rowClass}
              isLoading={query.isPending}
              empty="No calls for these filters."
              caption="Calls per VICIdial status per agent"
            />
          </section>
        </>
      )}
    </div>
  );
}
