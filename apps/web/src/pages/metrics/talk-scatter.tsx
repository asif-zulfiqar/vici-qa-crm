// Talk per call against talk per logged-in hour, one dot per agent over the whole range
// (GET /api/metrics/talk-scatter, agents.view). Right = talks more of the time they are logged
// in; up = longer calls. Agents without calls or logged-in time have no dot and are listed.
import { useMemo } from "react";
import type { MetricsTalkScatterResponse, TalkScatterPoint } from "@vici/shared";
import {
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { AgentLink } from "@/components/agent-link";
import { ChartCard } from "@/components/charts/chart-card";
import { ChartTooltip } from "@/components/charts/chart-tooltip";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { ErrorState } from "@/components/page-state";
import { agentLabel } from "@/hooks/use-agents";
import { useMetrics } from "@/hooks/use-metrics";
import { AXIS, GRID, hoveredDatum, SERIES, SURFACE, TICK } from "@/lib/chart";
import type { Column } from "@/lib/columns";
import { describeFilters, type FilterField } from "@/lib/filters";
import { formatDuration, formatLength } from "@/lib/time";

const FIELDS: readonly FilterField[] = ["dates", "agent", "team", "campaign"];

type Dot = { label: string; x: number; y: number; point: TalkScatterPoint };

/** Talk per logged-in hour in words: 1260 s -> "21 min / h". */
const perHour = (sec: number | null) => (sec === null ? "—" : `${Math.round(sec / 60)} min / h`);

const columns: Column<TalkScatterPoint>[] = [
  { id: "agent", header: "Agent", cell: (p) => <AgentLink agent={p} />, exportValue: agentLabel },
  { id: "calls", header: "Calls", align: "right", cell: (p) => p.calls.toLocaleString("en-US"), exportValue: (p) => p.calls },
  { id: "talk", header: "Talk", align: "right", cell: (p) => formatDuration(p.talkSec), exportValue: (p) => formatDuration(p.talkSec) },
  {
    id: "login",
    header: "Logged in",
    align: "right",
    cell: (p) => formatDuration(p.loggedInSec),
    exportValue: (p) => formatDuration(p.loggedInSec),
  },
  {
    id: "perCall",
    header: "Talk / call",
    align: "right",
    cell: (p) => formatLength(p.talkPerCallSec),
    exportValue: (p) => formatLength(p.talkPerCallSec),
  },
  {
    id: "perHour",
    header: "Talk / logged-in hour",
    align: "right",
    cell: (p) => perHour(p.talkPerLoggedInHourSec),
    exportValue: (p) => perHour(p.talkPerLoggedInHourSec),
  },
];

export function TalkScatter() {
  const { filters, apiQuery, query } = useMetrics<MetricsTalkScatterResponse>("/metrics/talk-scatter", FIELDS);
  const data = query.data;
  const { dots, missing } = useMemo(() => {
    const dots: Dot[] = [];
    const missing: TalkScatterPoint[] = [];
    for (const point of data?.points ?? []) {
      if (point.talkPerCallSec === null || point.talkPerLoggedInHourSec === null) missing.push(point);
      else dots.push({ label: point.vicidialUser, x: point.talkPerLoggedInHourSec / 60, y: point.talkPerCallSec, point });
    }
    return { dots, missing };
  }, [data]);

  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-0.5">
          <h2 className="text-base font-semibold">Talk per call vs talk per logged-in hour</h2>
          <p className="text-sm text-muted-foreground">Each dot is one agent over the whole date range.</p>
        </div>
        <ExportButtons
          title="Talk per call vs talk per logged-in hour"
          fileBase="talk-scatter"
          columns={columns}
          rows={data?.points}
          subtitle={describeFilters(filters, FIELDS)}
          range={filters}
          csv={{ path: "/metrics/talk-scatter", query: apiQuery }}
        />
      </div>

      {query.isError && (
        <ErrorState error={query.error} title="Could not load talk per call" onRetry={() => void query.refetch()} />
      )}

      {!(query.isError && !data) && (
        <>
          <ChartCard
            title="Agents"
            description="Right: more of the logged-in time on calls. Up: longer calls."
            isEmpty={Boolean(data) && dots.length === 0}
            emptyText="No agent with calls and logged-in time for these filters."
            updating={query.isFetching && Boolean(data)}
          >
            <ResponsiveContainer width="100%" height={300}>
              <ScatterChart margin={{ top: 16, right: 16, bottom: 8, left: 0 }}>
                <CartesianGrid stroke={GRID} />
                <XAxis
                  type="number"
                  dataKey="x"
                  // Room right of the last dot for its label.
                  domain={[0, (max: number) => Math.max(1, Math.ceil(max * 1.1))]}
                  name="Talk per logged-in hour"
                  tick={TICK}
                  tickLine={false}
                  axisLine={{ stroke: AXIS }}
                  tickFormatter={(v: number) => `${Math.round(v)} min`}
                  label={{ value: "Talk per logged-in hour", position: "insideBottom", offset: -4, fill: AXIS, fontSize: 11 }}
                  height={40}
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  // Room above the top dot for its label.
                  domain={[0, (max: number) => Math.max(10, Math.ceil(max * 1.15))]}
                  name="Talk per call"
                  tick={TICK}
                  tickLine={false}
                  axisLine={false}
                  width={52}
                  tickFormatter={(v: number) => formatLength(v)}
                />
                <ZAxis range={[90, 90]} />
                <Tooltip
                  cursor={false}
                  isAnimationActive={false}
                  content={({ active, payload }) => {
                    const d = hoveredDatum<Dot>(active, payload);
                    return (
                      <ChartTooltip
                        content={
                          d
                            ? {
                                title: `Agent ${agentLabel(d.point)}`,
                                rows: [
                                  { label: "talk per call", value: formatLength(d.point.talkPerCallSec) },
                                  { label: "talk per logged-in hour", value: perHour(d.point.talkPerLoggedInHourSec) },
                                  { label: "calls", value: d.point.calls.toLocaleString("en-US") },
                                ],
                              }
                            : null
                        }
                      />
                    );
                  }}
                />
                <Scatter data={dots} fill={SERIES[0]} stroke={SURFACE} strokeWidth={2} isAnimationActive={false}>
                  <LabelList dataKey="label" position="top" offset={8} fill="var(--muted-foreground)" fontSize={11} />
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
            {missing.length > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                No dot (no calls or no logged-in time): {missing.map((p) => agentLabel(p)).join(", ")}
              </p>
            )}
          </ChartCard>
          <DataTable
            columns={columns}
            rows={data?.points}
            rowKey={(p) => p.vicidialUser}
            isLoading={query.isPending}
            empty="No agents for these filters."
            caption="Talk per call and per logged-in hour per agent"
          />
        </>
      )}
    </section>
  );
}
