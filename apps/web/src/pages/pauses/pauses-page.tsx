// Pauses (Task 05): pause time per pause code per agent (GET /api/metrics/pauses), from the
// live floor readings (each reading counts until the next one, at most 2 minutes, so about 30 s
// accurate). Manual dialing pauses agents between calls, so "pause" is not "break": the codes
// (BREAK, LUNCH, LOGIN = paused since login, ...) say why.
import { useMemo } from "react";
import type { MetricsPausesResponse, PauseMetricRow } from "@vici/shared";
import { AgentLink } from "@/components/agent-link";
import { ChartCard } from "@/components/charts/chart-card";
import { StackedBars, type StackSeries } from "@/components/charts/stacked-bars";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { FilterBar } from "@/components/filter-bar";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/page-state";
import { agentLabel } from "@/hooks/use-agents";
import { useMetrics } from "@/hooks/use-metrics";
import { colourSlots, SERIES_OTHER } from "@/lib/chart";
import type { Column } from "@/lib/columns";
import { describeFilters, type FilterField } from "@/lib/filters";
import { bucketDay, bucketHeader, formatBucket, inUnit, timeUnit } from "@/lib/metrics";
import { pauseByAgent, pauseCodeColumns, secondsOf, withBucketTotals, type BucketRow } from "@/lib/pivot";
import { formatDuration } from "@/lib/time";

const FIELDS: readonly FilterField[] = ["dates", "period", "agent", "team", "campaign"];

type Row = BucketRow<Pick<PauseMetricRow, "totalSec" | "byCode">>;

export function PausesPage() {
  const { filters, apiQuery, problem, query } = useMetrics<MetricsPausesResponse>("/metrics/pauses", FIELDS);
  const data = query.data;
  const period = data?.period ?? filters.period;
  const codes = useMemo(() => pauseCodeColumns(data?.codes ?? []), [data]);
  const rows = useMemo(() => (data ? withBucketTotals(data.rows, data.totals) : undefined), [data]);

  const columns = useMemo<Column<Row>[]>(
    () => [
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
      {
        id: "total",
        header: "All pauses",
        align: "right",
        cell: (r) => formatDuration(r.totalSec),
        exportValue: (r) => formatDuration(r.totalSec),
      },
      ...codes.map(
        (c): Column<Row> => ({
          id: `code-${c.key}`,
          header: c.label,
          align: "right",
          cell: (r) => {
            const s = secondsOf(r.byCode, c.key);
            return s === 0 ? <span className="text-muted-foreground">—</span> : formatDuration(s);
          },
          exportValue: (r) => formatDuration(secondsOf(r.byCode, c.key)),
        }),
      ),
    ],
    [codes, period],
  );

  // Colours follow the code (the API's sorted list), never the amounts.
  const chart = useMemo(() => {
    const slots = colourSlots(codes.map((c) => c.key));
    const series: StackSeries[] = slots.shown.map((key) => ({
      key,
      label: codes.find((c) => c.key === key)?.label ?? key,
      colour: slots.colour(key),
    }));
    if (slots.folded.length > 0) series.push({ key: "__other__", label: "Other codes", colour: SERIES_OTHER });
    const agents = pauseByAgent(data?.rows ?? []);
    // Minutes while every agent has under 2 hours of pause, else hours.
    const unit = timeUnit(Math.max(0, ...agents.map((a) => a.totalSec)));
    const bars = agents.map((a) => {
      const values: Record<string, number> = {};
      for (const key of slots.shown) values[key] = inUnit(a.byCode[key] ?? 0, unit);
      if (slots.folded.length > 0) values.__other__ = inUnit(slots.folded.reduce((sum, key) => sum + (a.byCode[key] ?? 0), 0), unit);
      return { label: agentLabel(a), values };
    });
    return { series, bars, unit };
  }, [codes, data]);

  const updating = query.isFetching && Boolean(data);

  return (
    <div className="grid gap-6">
      <div>
        <PageHeader
          title="Pauses"
          description={
            <>
              Pause time per pause code, from the live floor readings (about 30 s accurate). LOGIN = paused since login.
              {updating && " · updating…"}
            </>
          }
          actions={
            <ExportButtons
              title="Pause time per pause code"
              fileBase="pauses"
              columns={columns}
              rows={rows}
              subtitle={describeFilters(filters, FIELDS)}
              range={filters}
              csv={{ path: "/metrics/pauses", query: apiQuery }}
            />
          }
        />
        <FilterBar fields={FIELDS} />
        {query.isError && <ErrorState error={query.error} title="Could not load the pauses" onRetry={() => void query.refetch()} />}
      </div>

      {problem === null && !(query.isError && !data) && (
        <>
          <ChartCard
            title="Pause time per agent"
            description={`${chart.unit.label} per pause code over the whole range.`}
            legend={chart.series.map((s) => ({ label: s.label, colour: s.colour }))}
            isEmpty={Boolean(data) && chart.bars.length === 0}
            emptyText="No pause time for these filters."
            updating={updating}
          >
            <StackedBars
              data={chart.bars}
              series={chart.series}
              formatValue={(v) => `${v.toLocaleString("en-US")} ${chart.unit.unit}`}
              formatTick={(v) => `${v} ${chart.unit.unit}`}
            />
          </ChartCard>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(r) => `${r.bucket}|${r.kind}|${r.vicidialUser}`}
            rowClassName={(r) => (r.kind === "total" ? "bg-muted/50 font-medium hover:bg-muted/50" : undefined)}
            isLoading={query.isPending}
            empty="No pause time for these filters."
            caption="Pause time per pause code per agent"
          />
        </>
      )}
    </div>
  );
}
