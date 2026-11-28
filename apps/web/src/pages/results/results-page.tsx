// Results (R10, Task 05, transfers.view): successes (calls whose outcome category counts as a
// success, e.g. Appointment set), contacts and conversion per agent per bucket
// (GET /api/metrics/results). A contact is a call whose category is not No answer, Voicemail,
// Ringing or Dead call; a call without a category is not a contact.
import { useMemo } from "react";
import type { MetricsResultsResponse, ResultValues } from "@vici/shared";
import { AgentLink } from "@/components/agent-link";
import { ChartCard } from "@/components/charts/chart-card";
import { ColumnChart } from "@/components/charts/column-chart";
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
import { bucketDay, bucketHeader, formatBucket, formatShare, shortBucket } from "@/lib/metrics";
import { resultsByAgent, withBucketTotals, type BucketRow } from "@/lib/pivot";

const FIELDS: readonly FilterField[] = ["dates", "period", "agent", "team", "campaign"];

type Row = BucketRow<ResultValues>;

const num = (n: number) => n.toLocaleString("en-US");

export function ResultsPage() {
  const { filters, apiQuery, problem, query } = useMetrics<MetricsResultsResponse>("/metrics/results", FIELDS);
  const data = query.data;
  const period = data?.period ?? filters.period;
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
      { id: "calls", header: "Calls", align: "right", cell: (r) => num(r.calls), exportValue: (r) => r.calls },
      { id: "contacts", header: "Contacts", align: "right", cell: (r) => num(r.contacts), exportValue: (r) => r.contacts },
      { id: "successes", header: "Successes", align: "right", cell: (r) => num(r.successes), exportValue: (r) => r.successes },
      {
        id: "conversion",
        header: "Conversion",
        align: "right",
        cell: (r) => formatShare(r.conversion),
        exportValue: (r) => formatShare(r.conversion),
      },
    ],
    [period],
  );

  const severalDays = data ? data.from !== data.to : false;
  const perBucket = useMemo(
    () =>
      (data?.totals ?? []).map((t) => ({
        key: t.bucket,
        label: shortBucket(t.bucket, period, severalDays),
        title: formatBucket(t.bucket, period),
        value: t.successes,
      })),
    [data, period, severalDays],
  );
  const perAgent = useMemo(
    () =>
      resultsByAgent(data?.rows ?? [])
        .filter((a) => a.conversion !== null)
        .map((a) => ({ key: a.vicidialUser, label: agentLabel(a), value: a.conversion ?? 0 }))
        .sort((a, b) => b.value - a.value),
    [data],
  );

  const updating = query.isFetching && Boolean(data);

  return (
    <div className="grid gap-6">
      <div>
        <PageHeader
          title="Results"
          description={
            <>
              Successes are calls whose outcome category counts as a success. Conversion = successes / contacts.
              {updating && " · updating…"}
            </>
          }
          actions={
            <ExportButtons
              title="Results"
              fileBase="results"
              columns={columns}
              rows={rows}
              subtitle={describeFilters(filters, FIELDS)}
              range={filters}
              csv={{ path: "/metrics/results", query: apiQuery }}
            />
          }
        />
        <FilterBar fields={FIELDS} />
        {query.isError && <ErrorState error={query.error} title="Could not load the results" onRetry={() => void query.refetch()} />}
      </div>

      {problem === null && !(query.isError && !data) && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title={`Successes per ${period}`}
              description="All agents together."
              isEmpty={Boolean(data) && perBucket.length === 0}
              updating={updating}
            >
              <ColumnChart data={perBucket} valueLabel="successes" formatValue={num} />
            </ChartCard>
            <ChartCard
              title="Conversion per agent"
              description="Successes / contacts over the whole range. Agents without contacts are left out."
              isEmpty={Boolean(data) && perAgent.length === 0}
              emptyText="No contacts for these filters."
              updating={updating}
            >
              <RankedBars data={perAgent} valueLabel="conversion" formatValue={formatShare} labelWidth={96} domainMax={1} />
            </ChartCard>
          </div>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(r) => `${r.bucket}|${r.kind}|${r.vicidialUser}`}
            rowClassName={(r) => (r.kind === "total" ? "bg-muted/50 font-medium hover:bg-muted/50" : undefined)}
            isLoading={query.isPending}
            empty="No calls for these filters."
            caption="Successes, contacts and conversion per agent"
          />
        </>
      )}
    </div>
  );
}
