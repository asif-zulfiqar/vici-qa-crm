// Agents (R1, R4): day totals per agent from GET /api/agents/daily, with a totals row.
// Two views: "Per agent" (each agent summed over the range) and "Per day" (one row per agent
// per day). Logged in = pause + wait + talk + dispo + dead (VICIdial's own login_time is
// wrong on our server, see PROJECT_CONTEXT).
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { AgentDay, AgentsDailyResponse, AgentTimes, AgentTotal } from "@vici/shared";
import { AgentLink } from "@/components/agent-link";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { FilterBar, FilterItem } from "@/components/filter-bar";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/page-state";
import { agentLabel } from "@/hooks/use-agents";
import { useCan } from "@/hooks/use-can";
import { useFilters } from "@/hooks/use-filters";
import { api } from "@/lib/api";
import { sumTimes } from "@/lib/agent-times";
import type { Column } from "@/lib/columns";
import { describeFilters, filtersToApiQuery, rangeError, type FilterField } from "@/lib/filters";
import { formatDay, formatDuration } from "@/lib/time";
import { choiceParam } from "@/lib/url-params";
import { cn } from "@/lib/utils";
import { LoggedInChart } from "./logged-in-chart";

const FIELDS: readonly FilterField[] = ["dates", "agent", "team"];
const VIEWS = ["agents", "days"] as const;
type View = (typeof VIEWS)[number];

type TotalRow = AgentTimes & { vicidialUser: string; fullName: string | null; days?: number; statDate?: string };

const TIME_COLUMNS: { id: keyof AgentTimes; header: string }[] = [
  { id: "loggedInSec", header: "Logged in" },
  { id: "talkSec", header: "Talk" },
  { id: "pauseSec", header: "Pause" },
  { id: "waitSec", header: "Wait" },
  { id: "dispoSec", header: "Dispo" },
  { id: "deadSec", header: "Dead" },
];

function timeColumns<T extends AgentTimes>(): Column<T>[] {
  return [
    { id: "calls", header: "Calls", align: "right", cell: (r) => r.calls.toLocaleString("en-US"), exportValue: (r) => r.calls },
    ...TIME_COLUMNS.map(
      (c): Column<T> => ({
        id: c.id,
        header: c.header,
        align: "right",
        cell: (r) => formatDuration(r[c.id]),
        exportValue: (r) => formatDuration(r[c.id]),
      }),
    ),
  ];
}

const isTotal = (r: { vicidialUser: string }) => r.vicidialUser === "";

const agentColumn = <T extends { vicidialUser: string; fullName: string | null; statDate?: string }>(): Column<T> => ({
  id: "agent",
  header: "Agent",
  cell: (r) => (isTotal(r) ? "Total" : <AgentLink agent={r} day={r.statDate} />),
  exportValue: (r) => (isTotal(r) ? "Total" : agentLabel(r)),
});

const perAgentColumns: Column<AgentTotal | TotalRow>[] = [
  agentColumn(),
  { id: "days", header: "Days", align: "right", cell: (r) => r.days ?? "", exportValue: (r) => r.days ?? null },
  ...timeColumns<AgentTotal | TotalRow>(),
];

const perDayColumns: Column<AgentDay | TotalRow>[] = [
  {
    id: "day",
    header: "Day (ET)",
    cell: (r) => (r.statDate ? formatDay(r.statDate) : ""),
    exportValue: (r) => r.statDate ?? "",
  },
  agentColumn(),
  ...timeColumns<AgentDay | TotalRow>(),
];

export function AgentsPage() {
  const { filters, params, setPageParams } = useFilters();
  const view: View = choiceParam(params, "view", VIEWS) || "agents";
  const canSeeAll = useCan("agents.view");
  const problem = rangeError(filters);
  const apiQuery = filtersToApiQuery(filters, FIELDS);

  const query = useQuery({
    queryKey: ["agents-daily", apiQuery],
    queryFn: ({ signal }) => api.get<AgentsDailyResponse>("/agents/daily", { query: apiQuery, signal }),
    enabled: problem === null,
    placeholderData: keepPreviousData,
  });

  const data = query.data;
  const total = useMemo<TotalRow[]>(() => {
    if (!data || data.days.length === 0) return [];
    return [{ vicidialUser: "", fullName: null, ...sumTimes(data.days) }];
  }, [data]);

  const subtitle = describeFilters(filters, FIELDS, [view === "agents" ? "Per agent" : "Per day"]);
  const exportProps = {
    title: "Agent totals",
    fileBase: "agents",
    subtitle,
    range: filters,
    footerRows: total,
    csv: { path: "/agents/daily", query: apiQuery },
  };

  return (
    <div>
      <PageHeader
        title="Agents"
        description={
          <>
            Day totals from VICIdial. Logged in = talk + pause + wait + dispo + dead.
            {query.isFetching && data && " · updating…"}
          </>
        }
        actions={
          view === "agents" ? (
            <ExportButtons {...exportProps} columns={perAgentColumns} rows={data?.totals} />
          ) : (
            <ExportButtons {...exportProps} columns={perDayColumns} rows={data?.days} />
          )
        }
      />

      <FilterBar fields={FIELDS} extraKeys={["view", "loggedIn"]}>
        <FilterItem label="View">
          <div role="radiogroup" aria-label="View" className="flex h-8 rounded-lg border p-0.5">
            {VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={view === v}
                onClick={() => setPageParams({ view: v === "agents" ? null : v })}
                className={cn(
                  "rounded-md px-2.5 text-sm transition-colors",
                  view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {v === "agents" ? "Per agent" : "Per day"}
              </button>
            ))}
          </div>
        </FilterItem>
      </FilterBar>

      {query.isError && (
        <div className="mb-4">
          <ErrorState error={query.error} title="Could not load agent totals" onRetry={() => void query.refetch()} />
        </div>
      )}

      {canSeeAll && problem === null && (
        <div className="mb-4">
          <LoggedInChart />
        </div>
      )}

      {problem === null &&
        !(query.isError && !data) &&
        (view === "agents" ? (
          <DataTable
            columns={perAgentColumns}
            rows={data?.totals}
            rowKey={(r) => r.vicidialUser || "total"}
            isLoading={query.isPending}
            footerRows={total}
            empty="No agent stats for these days. The sync fills them every 5 minutes."
            caption="Totals per agent"
          />
        ) : (
          <DataTable
            columns={perDayColumns}
            rows={data?.days}
            rowKey={(r) => `${r.statDate ?? ""}-${r.vicidialUser || "total"}`}
            isLoading={query.isPending}
            footerRows={total}
            empty="No agent stats for these days. The sync fills them every 5 minutes."
            caption="Totals per agent per day"
          />
        ))}
    </div>
  );
}
