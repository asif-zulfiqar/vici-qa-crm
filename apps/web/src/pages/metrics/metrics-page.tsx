// Agent metrics (Task 05): the period switch (hour / day / week / month) drives
// GET /api/metrics/agents. Charts: calls and talk per bucket (all agents together), and each
// agent's time split (talk / pause / wait / the rest over logged-in time). The table has one
// row per agent per bucket, then the bucket's total and team average. Below, with agents.view,
// talk per call against talk per logged-in hour for every agent.
import { useMemo } from "react";
import type { MetricsAgentsResponse } from "@vici/shared";
import { ChartCard } from "@/components/charts/chart-card";
import { ColumnChart, type ColumnDatum } from "@/components/charts/column-chart";
import { StackedBars, type StackSeries } from "@/components/charts/stacked-bars";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { FilterBar } from "@/components/filter-bar";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/page-state";
import { agentLabel } from "@/hooks/use-agents";
import { useCan } from "@/hooks/use-can";
import { useMetrics } from "@/hooks/use-metrics";
import { SERIES } from "@/lib/chart";
import { describeFilters, type FilterField } from "@/lib/filters";
import { formatBucket, formatShare, inUnit, metricTableRows, shortBucket, timeUnit, utilisationByAgent } from "@/lib/metrics";
import { metricColumns, metricRowClass, metricRowKey } from "./metric-columns";
import { TalkScatter } from "./talk-scatter";

const FIELDS: readonly FilterField[] = ["dates", "period", "agent", "team", "campaign"];

const UTILISATION: StackSeries[] = [
  { key: "talk", label: "Talk", colour: SERIES[0] },
  { key: "pause", label: "Pause", colour: SERIES[1] },
  { key: "wait", label: "Wait", colour: SERIES[2] },
  { key: "other", label: "Dispo + dead", colour: SERIES[3] },
];

export function MetricsPage() {
  const { filters, problem, apiQuery, query } = useMetrics<MetricsAgentsResponse>("/metrics/agents", FIELDS);
  const canSeeAll = useCan("agents.view");
  const data = query.data;
  const period = data?.period ?? filters.period;

  const rows = useMemo(() => (data ? metricTableRows(data.rows, data.totals, data.teamAverage) : undefined), [data]);
  const columns = useMemo(() => metricColumns(period), [period]);

  const severalDays = data ? data.from !== data.to : false;
  // Minutes for small totals (an axis of "0.225 h" is hard to read), hours from 2 hours up.
  const talkUnit = timeUnit(Math.max(0, ...(data?.totals ?? []).map((t) => t.talkSec)));
  const perBucket = useMemo(
    () =>
      (data?.totals ?? []).map((t) => ({
        key: t.bucket,
        label: shortBucket(t.bucket, period, severalDays),
        title: formatBucket(t.bucket, period),
        calls: t.calls,
        talk: inUnit(t.talkSec, talkUnit),
      })),
    [data, period, severalDays, talkUnit],
  );
  const callsData: ColumnDatum[] = perBucket.map((b) => ({ key: b.key, label: b.label, title: b.title, value: b.calls }));
  const talkData: ColumnDatum[] = perBucket.map((b) => ({ key: b.key, label: b.label, title: b.title, value: b.talk }));
  const utilisation = useMemo(
    () =>
      utilisationByAgent(data?.rows ?? []).map((a) => ({
        label: agentLabel(a),
        values: { talk: a.talk, pause: a.pause, wait: a.wait, other: a.other },
      })),
    [data],
  );

  const showContent = problem === null && !(query.isError && !data);
  const updating = query.isFetching && Boolean(data);

  return (
    <div className="grid gap-6">
      <div>
        <PageHeader
          title="Agent metrics"
          description={
            <>
              Per {period}, US Eastern. Logged in = talk + pause + wait + dispo + dead.
              {updating && " · updating…"}
            </>
          }
          actions={
            <ExportButtons
              title="Agent metrics"
              fileBase="agent-metrics"
              columns={columns}
              rows={rows}
              subtitle={describeFilters(filters, FIELDS)}
              range={filters}
              csv={{ path: "/metrics/agents", query: apiQuery }}
            />
          }
        />
        <FilterBar fields={FIELDS} />

        {query.isError && (
          <ErrorState error={query.error} title="Could not load the agent metrics" onRetry={() => void query.refetch()} />
        )}
      </div>

      {showContent && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title={`Calls per ${period}`}
              description="All agents together."
              isEmpty={Boolean(data) && callsData.length === 0}
              updating={updating}
            >
              <ColumnChart data={callsData} valueLabel="calls" formatValue={(v) => v.toLocaleString("en-US")} />
            </ChartCard>
            <ChartCard
              title={`Talk time per ${period}`}
              description={`${talkUnit.label} of talk, all agents together.`}
              isEmpty={Boolean(data) && talkData.length === 0}
              updating={updating}
            >
              <ColumnChart
                data={talkData}
                valueLabel="of talk"
                formatValue={(v) => `${v.toLocaleString("en-US")} ${talkUnit.unit}`}
                formatTick={(v) => `${v} ${talkUnit.unit}`}
                allowDecimals={talkUnit.unit === "h"}
              />
            </ChartCard>
          </div>

          <ChartCard
            title="Utilisation per agent"
            description="Share of logged-in time over the whole range."
            legend={UTILISATION.map((s) => ({ label: s.label, colour: s.colour }))}
            isEmpty={Boolean(data) && utilisation.length === 0}
            emptyText="No logged-in time for these filters."
            updating={updating}
          >
            <StackedBars data={utilisation} series={UTILISATION} formatValue={formatShare} formatTick={formatShare} domainMax={1} />
          </ChartCard>

          <DataTable
            columns={columns}
            rows={rows}
            rowKey={metricRowKey}
            rowClassName={metricRowClass}
            isLoading={query.isPending}
            empty="No agent metrics for these filters. The sync fills them every 5 minutes."
            caption="Agent metrics per agent per bucket, with totals and team average"
          />
        </>
      )}

      {canSeeAll && problem === null && <TalkScatter />}
    </div>
  );
}
