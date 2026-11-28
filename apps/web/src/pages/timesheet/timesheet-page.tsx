// Time sheet (Task 05, agents.view / hr.view): first seen, last seen and logged-in total per
// agent per day, with grand totals (GET /api/metrics/timesheet; always per day). First and last
// seen come from the live floor readings (about 30 s accurate). Two views like the Agents page:
// per day (one row per agent per day) and per agent (summed over the range).
import { useMemo } from "react";
import type { MetricsTimesheetResponse, TimesheetDay } from "@vici/shared";
import { AgentLink } from "@/components/agent-link";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { FilterBar, FilterItem } from "@/components/filter-bar";
import { Segmented } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/page-state";
import { TimeCell } from "@/components/time-cell";
import { agentLabel } from "@/hooks/use-agents";
import { useFilters } from "@/hooks/use-filters";
import { useMetrics } from "@/hooks/use-metrics";
import type { Column } from "@/lib/columns";
import { describeFilters, type FilterField } from "@/lib/filters";
import { formatDay, formatDuration, formatStamp } from "@/lib/time";
import { choiceParam } from "@/lib/url-params";

const FIELDS: readonly FilterField[] = ["dates", "agent", "team"];
const VIEWS = ["days", "agents"] as const;

type DayRow = TimesheetDay & { total?: boolean; days?: number; agents?: number };
type AgentRow = MetricsTimesheetResponse["totals"][number] & { total?: boolean; agents?: number };

const dayColumns: Column<DayRow>[] = [
  { id: "day", header: "Day (ET)", cell: (r) => (r.total ? "" : formatDay(r.day)), exportValue: (r) => (r.total ? "" : r.day) },
  {
    id: "agent",
    header: "Agent",
    cell: (r) => (r.total ? `Grand total · ${r.agents ?? 0} agents, ${r.days ?? 0} agent-days` : <AgentLink agent={r} day={r.day} />),
    exportValue: (r) => (r.total ? "Grand total" : agentLabel(r)),
  },
  {
    id: "first",
    header: "First seen",
    cell: (r) => (r.total ? "" : <TimeCell value={r.firstSeenAt} />),
    exportValue: (r) => (r.firstSeenAt ? formatStamp(r.firstSeenAt) : ""),
  },
  {
    id: "last",
    header: "Last seen",
    cell: (r) => (r.total ? "" : <TimeCell value={r.lastSeenAt} />),
    exportValue: (r) => (r.lastSeenAt ? formatStamp(r.lastSeenAt) : ""),
  },
  {
    id: "login",
    header: "Logged in",
    align: "right",
    cell: (r) => formatDuration(r.loggedInSec),
    exportValue: (r) => formatDuration(r.loggedInSec),
  },
];

const agentColumns: Column<AgentRow>[] = [
  {
    id: "agent",
    header: "Agent",
    cell: (r) => (r.total ? `Grand total · ${r.agents ?? 0} agents` : <AgentLink agent={r} />),
    exportValue: (r) => (r.total ? "Grand total" : agentLabel(r)),
  },
  { id: "days", header: "Days", align: "right", cell: (r) => r.days, exportValue: (r) => r.days },
  {
    id: "login",
    header: "Logged in",
    align: "right",
    cell: (r) => formatDuration(r.loggedInSec),
    exportValue: (r) => formatDuration(r.loggedInSec),
  },
];

export function TimesheetPage() {
  const { params, setPageParams } = useFilters();
  const view = choiceParam(params, "view", VIEWS) || "days";
  const { filters, apiQuery, problem, query } = useMetrics<MetricsTimesheetResponse>("/metrics/timesheet", FIELDS);
  const data = query.data;

  const dayFooter = useMemo<DayRow[]>(
    () =>
      data && data.rows.length > 0
        ? [
            {
              vicidialUser: "",
              fullName: null,
              day: "",
              firstSeenAt: null,
              lastSeenAt: null,
              loggedInSec: data.grandTotal.loggedInSec,
              total: true,
              days: data.grandTotal.days,
              agents: data.grandTotal.agents,
            },
          ]
        : [],
    [data],
  );
  const agentFooter = useMemo<AgentRow[]>(
    () =>
      data && data.totals.length > 0
        ? [
            {
              vicidialUser: "",
              fullName: null,
              days: data.grandTotal.days,
              loggedInSec: data.grandTotal.loggedInSec,
              total: true,
              agents: data.grandTotal.agents,
            },
          ]
        : [],
    [data],
  );

  const subtitle = describeFilters(filters, FIELDS, [view === "days" ? "Per day" : "Per agent"]);
  const common = { title: "Time sheet", fileBase: "timesheet", subtitle, range: filters, csv: { path: "/metrics/timesheet", query: apiQuery } };
  const empty = "No readings for these days. First and last seen come from the live floor sync.";

  return (
    <div>
      <PageHeader
        title="Time sheet"
        description={
          <>
            First and last live floor reading per agent per day (about 30 s accurate), and logged-in time.
            {query.isFetching && data && " · updating…"}
          </>
        }
        actions={
          view === "days" ? (
            <ExportButtons {...common} columns={dayColumns} rows={data?.rows} footerRows={dayFooter} />
          ) : (
            <ExportButtons {...common} columns={agentColumns} rows={data?.totals} footerRows={agentFooter} />
          )
        }
      />
      <FilterBar fields={FIELDS} extraKeys={["view"]}>
        <FilterItem label="View">
          <div className="flex h-8 items-center">
            <Segmented
              ariaLabel="View"
              value={view}
              options={[
                { value: "days", label: "Per day" },
                { value: "agents", label: "Per agent" },
              ]}
              onChange={(v) => setPageParams({ view: v === "days" ? null : v })}
            />
          </div>
        </FilterItem>
      </FilterBar>

      {query.isError && (
        <div className="mb-4">
          <ErrorState error={query.error} title="Could not load the time sheet" onRetry={() => void query.refetch()} />
        </div>
      )}

      {problem === null &&
        !(query.isError && !data) &&
        (view === "days" ? (
          <DataTable
            columns={dayColumns}
            rows={data?.rows}
            rowKey={(r) => `${r.day}|${r.vicidialUser}`}
            footerRows={dayFooter}
            isLoading={query.isPending}
            empty={empty}
            caption="Time sheet per agent per day"
          />
        ) : (
          <DataTable
            columns={agentColumns}
            rows={data?.totals}
            rowKey={(r) => r.vicidialUser || "total"}
            footerRows={agentFooter}
            isLoading={query.isPending}
            empty={empty}
            caption="Time sheet per agent"
          />
        ))}
    </div>
  );
}
