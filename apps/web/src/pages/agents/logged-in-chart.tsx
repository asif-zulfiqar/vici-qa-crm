// How many agents logged in per day or per month (GET /api/metrics/logged-in, agents.view),
// for the same days and team as the table below. The switch is `?loggedIn=month` in the URL.
import type { MetricsLoggedInResponse } from "@vici/shared";
import { ChartCard } from "@/components/charts/chart-card";
import { ColumnChart, type ColumnDatum } from "@/components/charts/column-chart";
import { Segmented } from "@/components/form-field";
import { ErrorState } from "@/components/page-state";
import { useFilters } from "@/hooks/use-filters";
import { useMetrics } from "@/hooks/use-metrics";
import type { FilterField } from "@/lib/filters";
import { formatBucket, shortBucket } from "@/lib/metrics";
import { choiceParam } from "@/lib/url-params";

const FIELDS: readonly FilterField[] = ["dates", "agent", "team"];
const PERIODS = ["day", "month"] as const;

export function LoggedInChart() {
  const { params, setPageParams } = useFilters();
  const period = choiceParam(params, "loggedIn", PERIODS) || "day";
  const { query } = useMetrics<MetricsLoggedInResponse>("/metrics/logged-in", FIELDS, { extra: { period } });
  const data = query.data;
  const shown = data?.period ?? period;
  const chartData: ColumnDatum[] = (data?.buckets ?? []).map((b) => ({
    key: b.bucket,
    label: shortBucket(b.bucket, shown, true),
    title: `${formatBucket(b.bucket, shown)}${b.vicidialUsers.length > 0 ? ` · ${b.vicidialUsers.join(", ")}` : ""}`,
    value: b.agents,
  }));

  if (query.isError && !data) {
    return <ErrorState error={query.error} title="Could not load agents logged in" onRetry={() => void query.refetch()} />;
  }

  return (
    <ChartCard
      title={`Agents logged in per ${shown}`}
      description={
        <span className="flex flex-wrap items-center gap-2">
          Distinct agents with logged-in time.
          <Segmented
            ariaLabel="Agents logged in per"
            value={period}
            options={[
              { value: "day", label: "Per day" },
              { value: "month", label: "Per month" },
            ]}
            onChange={(p) => setPageParams({ loggedIn: p === "day" ? null : p })}
          />
        </span>
      }
      isEmpty={Boolean(data) && chartData.length === 0}
      emptyText="Nobody logged in on these days."
      updating={query.isFetching && Boolean(data)}
    >
      <ColumnChart data={chartData} valueLabel="agents" formatValue={(v) => v.toLocaleString("en-US")} height={160} />
    </ChartCard>
  );
}
