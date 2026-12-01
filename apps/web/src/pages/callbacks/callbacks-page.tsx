// Callbacks (R11, Task 05, callbacks.view): due today, upcoming and missed (the time has passed
// and the lead is still CALLBK), with counts per agent (GET /api/callbacks?agent=&team=).
// "Today" is the Eastern day. Phone, lead and comments come masked without calls.view_pii.
// Refreshed every 5 minutes (the worker reads callbacks on its own schedule).
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { CallbackItem, CallbacksResponse, CallbackState } from "@vici/shared";
import { AgentLink } from "@/components/agent-link";
import { FlagBadge } from "@/components/badges";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { FilterBar } from "@/components/filter-bar";
import { Segmented } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/page-state";
import { TimeCell } from "@/components/time-cell";
import { agentLabel } from "@/hooks/use-agents";
import { useFilters } from "@/hooks/use-filters";
import { api } from "@/lib/api";
import type { Column } from "@/lib/columns";
import { describeFilters, filtersToApiQuery, type FilterField } from "@/lib/filters";
import type { StatusTone } from "@/lib/status";
import { formatStamp } from "@/lib/time";
import { choiceParam } from "@/lib/url-params";
import { cn } from "@/lib/utils";

const FIELDS: readonly FilterField[] = ["agent", "team"];
const LISTS = ["missed", "due_today", "upcoming"] as const satisfies readonly CallbackState[];

const LIST_INFO: Record<CallbackState, { label: string; tone: StatusTone; key: "missed" | "dueToday" | "upcoming" }> = {
  missed: { label: "Missed", tone: "dead", key: "missed" },
  due_today: { label: "Due today", tone: "paused", key: "dueToday" },
  upcoming: { label: "Upcoming", tone: "waiting", key: "upcoming" },
};

const hidden = <span className="text-muted-foreground">hidden</span>;

const itemColumns: Column<CallbackItem>[] = [
  { id: "time", header: "Callback time", cell: (c) => <TimeCell value={c.callbackAt} />, exportValue: (c) => formatStamp(c.callbackAt) },
  {
    id: "state",
    header: "State",
    cell: (c) => <FlagBadge tone={LIST_INFO[c.state].tone}>{LIST_INFO[c.state].label}</FlagBadge>,
    exportValue: (c) => LIST_INFO[c.state].label,
  },
  {
    id: "agent",
    header: "Agent",
    cell: (c) =>
      c.vicidialUser ? <AgentLink agent={{ vicidialUser: c.vicidialUser, fullName: c.fullName }} /> : <span className="text-muted-foreground">anyone</span>,
    exportValue: (c) => (c.vicidialUser ? agentLabel({ vicidialUser: c.vicidialUser, fullName: c.fullName }) : "anyone"),
  },
  {
    id: "phone",
    header: "Phone",
    cell: (c) => <span className="whitespace-nowrap tabular-nums">{c.phone ?? "—"}</span>,
    exportValue: (c) => c.phone,
  },
  {
    id: "lead",
    header: "Lead",
    cell: (c) => (c.leadMasked ? hidden : <span className="tabular-nums">{c.leadId ?? "—"}</span>),
    exportValue: (c) => (c.leadMasked ? "hidden" : c.leadId),
  },
  { id: "status", header: "Lead status", cell: (c) => c.status ?? "—", exportValue: (c) => c.status },
  {
    id: "comments",
    header: "Comments",
    cell: (c) =>
      c.comments ? (
        <span title={c.comments} className="line-clamp-2 max-w-80 text-xs break-words">
          {c.comments}
        </span>
      ) : c.leadMasked ? (
        hidden
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
    exportValue: (c) => c.comments,
  },
];

type AgentCount = CallbacksResponse["perAgent"][number];

const agentColumns: Column<AgentCount>[] = [
  {
    id: "agent",
    header: "Agent",
    // vicidialUser "" = callbacks any agent may take.
    cell: (a) => (a.vicidialUser ? <AgentLink agent={a} /> : <span className="text-muted-foreground">anyone</span>),
    exportValue: (a) => (a.vicidialUser ? agentLabel(a) : "anyone"),
  },
  { id: "missed", header: "Missed", align: "right", cell: (a) => a.missed, exportValue: (a) => a.missed },
  { id: "dueToday", header: "Due today", align: "right", cell: (a) => a.dueToday, exportValue: (a) => a.dueToday },
  { id: "upcoming", header: "Upcoming", align: "right", cell: (a) => a.upcoming, exportValue: (a) => a.upcoming },
];

export function CallbacksPage() {
  const { filters, params, setPageParams } = useFilters();
  const list: CallbackState = choiceParam(params, "list", LISTS) || "missed";
  const apiQuery = filtersToApiQuery(filters, FIELDS);
  const query = useQuery({
    queryKey: ["callbacks", apiQuery],
    queryFn: ({ signal }) => api.get<CallbacksResponse>("/callbacks", { query: apiQuery, signal }),
    refetchInterval: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  const items = data ? data[LIST_INFO[list].key] : undefined;
  // Every callback (missed, due today, upcoming) for the export; the API CSV has them all too.
  const all = useMemo(() => (data ? [...data.missed, ...data.dueToday, ...data.upcoming] : undefined), [data]);
  // Two callbacks can look alike (masked lead, same time): the position keeps the row key unique.
  const position = useMemo(() => new Map((items ?? []).map((c, i) => [c, i] as const)), [items]);
  const subtitle = describeFilters(filters, FIELDS, [data ? `As of ${formatStamp(data.asOf)}` : null]);

  return (
    <div className="grid gap-6">
      <div>
        <PageHeader
          title="Callbacks"
          description={
            <>
              Missed = the callback time has passed and the lead is still CALLBK. Days are US Eastern.
              {query.isFetching && data && " · updating…"}
            </>
          }
          actions={
            <ExportButtons
              title="Callbacks"
              fileBase="callbacks"
              columns={itemColumns}
              rows={all}
              subtitle={subtitle}
              csv={{ path: "/callbacks", query: apiQuery }}
            />
          }
        />
        <FilterBar fields={FIELDS} extraKeys={["list"]} />
        {query.isError && <ErrorState error={query.error} title="Could not load the callbacks" onRetry={() => void query.refetch()} />}
      </div>

      {!(query.isError && !data) && (
        <>
          <div className="grid grid-cols-3 gap-3 sm:max-w-xl">
            {LISTS.map((state) => (
              <button
                key={state}
                type="button"
                onClick={() => setPageParams({ list: state === "missed" ? null : state })}
                aria-pressed={list === state}
                className={cn(
                  "grid gap-1 rounded-xl border bg-card p-4 text-left shadow-xs transition-colors hover:bg-muted/50",
                  list === state && "border-primary/60 ring-2 ring-primary/30",
                  state === "missed" && data && data.missed.length > 0 && "[&>div:last-child]:text-destructive",
                )}
              >
                <div className="type-label">{LIST_INFO[state].label}</div>
                <div className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
                  {data ? data[LIST_INFO[state].key].length : "–"}
                </div>
              </button>
            ))}
          </div>

          <section className="grid gap-2">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex items-center gap-3">
                <h2 className="type-section-title">Callbacks</h2>
                <Segmented
                  ariaLabel="Which callbacks"
                  value={list}
                  options={LISTS.map((s) => ({ value: s, label: LIST_INFO[s].label }))}
                  onChange={(s) => setPageParams({ list: s === "missed" ? null : s })}
                />
              </div>
            </div>
            <DataTable
              columns={itemColumns}
              rows={items}
              rowKey={(c) => `${c.state}-${position.get(c) ?? c.callbackAt}`}
              isLoading={query.isPending}
              empty={`No ${LIST_INFO[list].label.toLowerCase()} callbacks.`}
              caption={`Callbacks: ${LIST_INFO[list].label}`}
            />
          </section>

          <section className="grid gap-2">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="type-section-title">Per agent</h2>
              <ExportButtons
                title="Callbacks per agent"
                fileBase="callbacks-per-agent"
                columns={agentColumns}
                rows={data?.perAgent}
                subtitle={describeFilters(filters, FIELDS)}
              />
            </div>
            <DataTable
              columns={agentColumns}
              rows={data?.perAgent}
              rowKey={(a) => a.vicidialUser}
              isLoading={query.isPending}
              empty="No callbacks for these filters."
              caption="Callbacks per agent"
            />
          </section>
        </>
      )}
    </div>
  );
}
