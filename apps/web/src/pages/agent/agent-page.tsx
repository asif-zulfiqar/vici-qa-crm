// One agent's day (Task 05): opened by clicking an agent anywhere. The day's timeline (status
// bands from the live floor readings and one mark per call, GET /api/agents/:user/timeline),
// the day's totals and the metrics per hour (GET /api/metrics/agents for this agent and day),
// and the day's calls. The day is `?day=YYYY-MM-DD` (Eastern), today by default.
import { useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { AgentTimelineResponse, MetricsAgentsResponse, TimelineCall } from "@vici/shared";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { OutcomeBadge } from "@/components/badges";
import { DataTable } from "@/components/data-table";
import { DayPicker } from "@/components/day-picker";
import { ExportButtons } from "@/components/export-buttons";
import { PageHeader } from "@/components/page-header";
import { ErrorState, Spinner } from "@/components/page-state";
import { StatCard, StatGrid } from "@/components/stat-card";
import { StatusTimeline } from "@/components/status-timeline";
import { TimeCell } from "@/components/time-cell";
import { Button } from "@/components/ui/button";
import { agentLabel } from "@/hooks/use-agents";
import { useCan } from "@/hooks/use-can";
import { api } from "@/lib/api";
import type { Column } from "@/lib/columns";
import { formatShare, metricTableRows, type MetricTableRow } from "@/lib/metrics";
import { addDays, easternDay, formatDay, formatDuration, formatLength, formatStamp, isDay } from "@/lib/time";
import { isRecordingId, patchParams } from "@/lib/url-params";
import { CallDetailSheet } from "../calls/call-detail-sheet";
import { StatusCell } from "../calls/call-cells";
import { metricColumns, metricRowKey } from "../metrics/metric-columns";

/** A plausible VICIdial user id (letters, digits and _ . @ -, at most 40); anything else is not looked up. */
const isAgentId = (value: string | undefined): value is string => typeof value === "string" && /^[A-Za-z0-9_.@-]{1,40}$/.test(value);

export function AgentPage() {
  const { user } = useParams();
  const [params, setParams] = useSearchParams();
  const today = easternDay();
  const dayParam = params.get("day");
  const day = isDay(dayParam) && dayParam <= today ? dayParam : today;
  const openCall = params.get("call");
  const canOpenCalls = useCan("calls.view");
  const valid = isAgentId(user);

  const timeline = useQuery({
    queryKey: ["agent-timeline", user, day],
    queryFn: ({ signal }) =>
      api.get<AgentTimelineResponse>(`/agents/${encodeURIComponent(user ?? "")}/timeline`, { query: { day }, signal }),
    enabled: valid,
    placeholderData: keepPreviousData,
  });
  const metricsQuery = { from: day, to: day, agent: user, period: "hour" };
  const hourly = useQuery({
    queryKey: ["metrics", "/metrics/agents", metricsQuery],
    queryFn: ({ signal }) => api.get<MetricsAgentsResponse>("/metrics/agents", { query: metricsQuery, signal }),
    enabled: valid,
    placeholderData: keepPreviousData,
  });
  const dayQuery = { from: day, to: day, agent: user, period: "day" };
  const daily = useQuery({
    queryKey: ["metrics", "/metrics/agents", dayQuery],
    queryFn: ({ signal }) => api.get<MetricsAgentsResponse>("/metrics/agents", { query: dayQuery, signal }),
    enabled: valid,
    placeholderData: keepPreviousData,
  });

  // Only this agent's rows: the total of one agent is the same row again.
  const hourRows = useMemo(
    () => (hourly.data ? metricTableRows(hourly.data.rows, [], []) : undefined),
    [hourly.data],
  );
  const hourColumns = useMemo(() => metricColumns("hour").filter((c) => c.id !== "agent"), []);
  const dayTotal = daily.data?.rows.find((r) => r.vicidialUser === user) ?? null;

  const setDay = (next: string) =>
    setParams((prev) => patchParams(prev, { day: next === today ? null : next, call: null }, { keepPage: true }), { replace: true });
  const setCall = (recordingId: string | null) =>
    setParams((prev) => patchParams(prev, { call: recordingId }, { keepPage: true }), { replace: true });

  const name = timeline.data ? agentLabel(timeline.data) : (user ?? "");
  const calls = timeline.data?.calls ?? [];

  const callColumns: Column<TimelineCall>[] = [
    { id: "time", header: "Time", cell: (c) => <TimeCell value={c.startedAt} withSeconds />, exportValue: (c) => formatStamp(c.startedAt) },
    {
      id: "length",
      header: "Length",
      align: "right",
      cell: (c) => formatLength(c.durationSec),
      exportValue: (c) => formatLength(c.durationSec),
    },
    { id: "status", header: "Status", cell: (c) => <StatusCell call={c} />, exportValue: (c) => c.status },
    { id: "outcome", header: "Outcome", cell: (c) => <OutcomeBadge outcome={c.outcome} />, exportValue: (c) => c.outcome?.name ?? "" },
  ];

  if (!valid) {
    return (
      <div className="grid gap-4">
        <PageHeader title="Agent" />
        <p className="text-sm text-muted-foreground">This is not a valid agent id.</p>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <div>
        <Link to="/agents" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden />
          Agents
        </Link>
        <PageHeader
          title={`Agent ${name}`}
          description={`${formatDay(day)} (US Eastern)${timeline.isFetching && timeline.data ? " · updating…" : ""}`}
          actions={
            <div className="flex flex-wrap items-center gap-1">
              <Button variant="outline" size="icon-sm" aria-label="Day before" onClick={() => setDay(addDays(day, -1))}>
                <ChevronLeft />
              </Button>
              <DayPicker day={day} today={today} onChange={setDay} className="w-40" />
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Next day"
                disabled={day >= today}
                onClick={() => setDay(addDays(day, 1))}
              >
                <ChevronRight />
              </Button>
              {day !== today && (
                <Button variant="ghost" size="sm" onClick={() => setDay(today)}>
                  Today
                </Button>
              )}
            </div>
          }
        />
      </div>

      <section className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs">
        <h2 className="type-section-title">Timeline</h2>
        {timeline.isPending && <Spinner />}
        {timeline.isError && (
          <ErrorState error={timeline.error} title="Could not load the timeline" onRetry={() => void timeline.refetch()} />
        )}
        {timeline.data && (
          <StatusTimeline
            bands={timeline.data.bands}
            calls={timeline.data.calls}
            onOpenCall={canOpenCalls ? (id) => setCall(id) : undefined}
          />
        )}
      </section>

      <section className="grid gap-3">
        <h2 className="type-section-title">Day totals</h2>
        {daily.isError && <ErrorState error={daily.error} title="Could not load the day totals" onRetry={() => void daily.refetch()} />}
        {daily.isPending && <Spinner />}
        {daily.data &&
          (dayTotal ? (
            <StatGrid>
              <StatCard
                label="Calls"
                value={dayTotal.calls.toLocaleString("en-US")}
                context={`${dayTotal.numbersDialed.toLocaleString("en-US")} numbers dialed`}
                trend={(hourRows ?? []).filter((r) => r.kind === "agent").map((r) => r.calls)}
                trendLabel="Calls per hour"
              />
              <StatCard label="Logged in" value={formatDuration(dayTotal.loggedInSec)} context={`wait ${formatDuration(dayTotal.waitSec)}`} />
              <StatCard
                label="Talk"
                value={formatDuration(dayTotal.talkSec)}
                context={`${formatShare(dayTotal.talkShare)} of logged in · ${formatLength(dayTotal.talkPerCallSec)} per call`}
              />
              <StatCard label="Pause" value={formatDuration(dayTotal.pauseSec)} context={`${formatShare(dayTotal.pauseShare)} of logged in`} />
            </StatGrid>
          ) : (
            <p className="text-sm text-muted-foreground">No stats for this agent on this day.</p>
          ))}
      </section>

      <section className="grid gap-2">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="type-section-title">Per hour</h2>
          <ExportButtons<MetricTableRow>
            title={`Agent ${name} per hour`}
            fileBase={`agent-${user}-hours`}
            columns={hourColumns}
            rows={hourRows}
            subtitle={`${formatDay(day)} (ET) · Agent ${name}`}
            range={{ from: day, to: day }}
            csv={{ path: "/metrics/agents", query: metricsQuery }}
          />
        </div>
        {hourly.isError && <ErrorState error={hourly.error} title="Could not load the hours" onRetry={() => void hourly.refetch()} />}
        {!(hourly.isError && !hourly.data) && (
          <DataTable
            columns={hourColumns}
            rows={hourRows}
            rowKey={metricRowKey}
            isLoading={hourly.isPending}
            empty="No stats for this agent on this day."
            caption="The agent's metrics per hour"
          />
        )}
      </section>

      <section className="grid gap-2">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="type-section-title">
            Calls <span className="font-normal text-muted-foreground">({calls.length})</span>
          </h2>
          <ExportButtons
            title={`Agent ${name} calls`}
            fileBase={`agent-${user}-calls`}
            columns={callColumns}
            rows={timeline.data?.calls}
            subtitle={`${formatDay(day)} (ET) · Agent ${name}`}
            range={{ from: day, to: day }}
          />
        </div>
        {timeline.data && (
          <DataTable
            columns={callColumns}
            rows={calls}
            rowKey={(c) => c.recordingId}
            empty="No calls on this day."
            onRowClick={canOpenCalls ? (c) => setCall(c.recordingId) : undefined}
            isSelected={(c) => c.recordingId === openCall}
            caption="The agent's calls on this day"
          />
        )}
      </section>

      {canOpenCalls && (
        <CallDetailSheet
          recordingId={isRecordingId(openCall) ? openCall : null}
          onClose={() => setCall(null)}
          onOpenCall={(id) => setCall(id)}
        />
      )}
    </div>
  );
}
