// Live floor (R5, R6): who is logged in now, their status and for how long. Refetched every
// 30 s (the worker reads the dialer every 30 s; faster would show nothing new). Between
// refreshes "time in status" counts up every second. When the data is older than 2 minutes
// the API says `stale`: then we warn and stop counting, so old data never looks live.
// Alerts (agents over a limit) show above the tiles; clicking an agent opens their live drawer.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { LiveFloorAgent, LiveFloorResponse } from "@vici/shared";
import { TriangleAlert } from "lucide-react";
import { StatusBadge } from "@/components/badges";
import { StatCard } from "@/components/stat-card";
import { StatusTime } from "@/components/status-time";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { FilterBar } from "@/components/filter-bar";
import { PageHeader } from "@/components/page-header";
import { ErrorState, Spinner } from "@/components/page-state";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { agentLabel } from "@/hooks/use-agents";
import { useFilters } from "@/hooks/use-filters";
import { useNow } from "@/hooks/use-now";
import { api } from "@/lib/api";
import type { Column } from "@/lib/columns";
import { describeFilters } from "@/lib/filters";
import { formatStatusTime, liveSeconds, minutesOld } from "@/lib/live";
import { TONE_TEXT, type StatusTone } from "@/lib/status";
import { formatTimeEt, formatTimePkt } from "@/lib/time";
import { textParam } from "@/lib/url-params";
import { cn } from "@/lib/utils";
import { LiveAgentSheet } from "./live-agent-sheet";
import { LiveAlerts } from "./live-alerts";

const LIVE_FLOOR_REFRESH_MS = 30_000;

const TILES: { key: keyof LiveFloorResponse["summary"]; label: string; tone: StatusTone | null; hint?: string }[] = [
  { key: "loggedIn", label: "Logged in", tone: null },
  { key: "inCall", label: "In call", tone: "incall", hint: "INCALL, QUEUE" },
  { key: "waiting", label: "Waiting", tone: "waiting", hint: "READY, CLOSER" },
  { key: "paused", label: "Paused", tone: "paused", hint: "PAUSED" },
  { key: "other", label: "Dispo / other", tone: "dispo", hint: "DISPO, DEAD, ..." },
];

function SummaryTiles({ summary }: { summary: LiveFloorResponse["summary"] }) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
      {TILES.map((tile, index) => (
        <StatCard
          key={tile.key}
          label={tile.label}
          hint={tile.hint}
          value={summary[tile.key]}
          valueClassName={tile.tone ? TONE_TEXT[tile.tone] : undefined}
          context={tile.key === "loggedIn" ? "agents right now" : summary.loggedIn > 0 ? `${Math.round((summary[tile.key] / summary.loggedIn) * 100)}% of logged in` : tile.hint}
          className={cn(index === 0 && "col-span-2 sm:col-span-1")}
        />
      ))}
    </div>
  );
}

/** Phones: one card per agent instead of the wide table. */
function AgentCards({
  agents,
  seconds,
  openUser,
  onOpen,
  empty,
}: {
  agents: readonly LiveFloorAgent[];
  seconds: (agent: LiveFloorAgent) => number;
  openUser: string | null;
  onOpen: (vicidialUser: string) => void;
  empty: string;
}) {
  if (agents.length === 0)
    return <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="grid grid-cols-1 gap-2" aria-label="Agents logged in now">
      {agents.map((a) => (
        <li key={a.vicidialUser}>
          <button
            type="button"
            onClick={() => onOpen(a.vicidialUser)}
            aria-current={a.vicidialUser === openUser ? "true" : undefined}
            className="grid w-full grid-cols-1 gap-1.5 rounded-xl border bg-card p-3 text-left shadow-xs transition-colors hover:bg-muted/60 aria-[current=true]:border-primary/40 aria-[current=true]:bg-primary/5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-medium">{agentLabel(a)}</span>
              <StatusBadge status={a.status} />
            </div>
            <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              <span className="min-w-0 truncate">
                {[a.pauseCode, a.campaignId, a.userGroup].filter(Boolean).join(" · ") || "—"}
              </span>
              <span className="shrink-0">
                <StatusTime plain seconds={seconds(a)} startKnown={a.statusStartKnown} className="font-semibold text-foreground" />
                {a.callsToday !== null && <span> · {a.callsToday} calls</span>}
              </span>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function LiveFloorPage() {
  const { filters, params, setPageParams } = useFilters();
  const openUser = textParam(params, "user") || null;
  const openAgent = (vicidialUser: string | null) => setPageParams({ user: vicidialUser });
  const now = useNow(1000);
  const query = useQuery({
    queryKey: ["live-floor", filters.team],
    queryFn: ({ signal }) => api.get<LiveFloorResponse>("/live-floor", { query: { team: filters.team }, signal }),
    refetchInterval: LIVE_FLOOR_REFRESH_MS,
    // The screen can run on a TV all day: also refresh when the tab is not focused.
    refetchIntervalInBackground: true,
    placeholderData: keepPreviousData,
  });

  const data = query.data;
  const receivedAt = query.dataUpdatedAt;
  const stale = data?.stale ?? false;
  const seconds = (agent: LiveFloorAgent) => liveSeconds(agent.secondsInStatus, receivedAt, now.getTime(), stale);

  const columns: Column<LiveFloorAgent>[] = [
    { id: "agent", header: "Agent", cell: (a) => <span className="font-medium">{agentLabel(a)}</span>, exportValue: agentLabel },
    { id: "team", header: "Team", cell: (a) => a.userGroup ?? "—", exportValue: (a) => a.userGroup },
    { id: "status", header: "Status", cell: (a) => <StatusBadge status={a.status} />, exportValue: (a) => a.status },
    {
      id: "pause",
      header: "Pause code",
      cell: (a) => a.pauseCode ?? <span className="text-muted-foreground">—</span>,
      exportValue: (a) => a.pauseCode,
    },
    { id: "campaign", header: "Campaign", cell: (a) => a.campaignId ?? "—", exportValue: (a) => a.campaignId },
    {
      id: "time",
      header: "Time in status",
      align: "right",
      cell: (a) => <StatusTime seconds={seconds(a)} startKnown={a.statusStartKnown} />,
      exportValue: (a) => formatStatusTime(seconds(a), a.statusStartKnown),
    },
    {
      id: "calls",
      header: "Calls today",
      align: "right",
      cell: (a) => a.callsToday ?? "—",
      exportValue: (a) => a.callsToday,
    },
  ];

  const asOf = data?.asOf ?? null;
  const emptyText = filters.team ? `Nobody of team ${filters.team} is logged in right now.` : "Nobody is logged in right now.";

  return (
    <div>
      <PageHeader
        title="Live floor"
        description={
          asOf ? (
            <span className="tabular-nums">
              Data as of {formatTimeEt(asOf, true)} · {formatTimePkt(asOf)} · refreshes every 30 s
              {query.isFetching && " · updating…"}
            </span>
          ) : (
            "Who is logged in now, refreshed every 30 s"
          )
        }
        actions={
          <ExportButtons
            title="Live floor"
            fileBase="live-floor"
            columns={columns}
            rows={data?.agents}
            subtitle={describeFilters(filters, ["team"], [
              filters.team ? null : "All teams",
              asOf ? `Data as of ${formatTimeEt(asOf, true)} · ${formatTimePkt(asOf)}` : null,
            ])}
          />
        }
      />

      <FilterBar fields={["team"]} />

      {data && stale && (
        <Alert className="mb-4 border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <TriangleAlert aria-hidden />
          <AlertTitle>
            {asOf ? `Data is ${minutesOld(asOf, now.getTime())} minutes old` : "No live floor data yet"}
          </AlertTitle>
          <AlertDescription className="text-current/80">
            The sync with the dialer is not running or cannot reach it. This is not the live state; times in status are
            not counting.
          </AlertDescription>
        </Alert>
      )}

      {query.isError && (
        <div className="mb-4">
          <ErrorState
            error={query.error}
            title={data ? "Could not refresh the live floor (showing the last data)" : "Could not load the live floor"}
            onRetry={() => void query.refetch()}
          />
        </div>
      )}

      <LiveAlerts team={filters.team} onOpenAgent={openAgent} />

      {query.isPending && <Spinner />}

      {data && (
        <>
          <SummaryTiles summary={data.summary} />
          <div className="md:hidden">
            <AgentCards agents={data.agents} seconds={seconds} openUser={openUser} onOpen={openAgent} empty={emptyText} />
          </div>
          <DataTable
            className="hidden md:block"
            columns={columns}
            rows={data.agents}
            rowKey={(a) => a.vicidialUser}
            onRowClick={(a) => openAgent(a.vicidialUser)}
            isSelected={(a) => a.vicidialUser === openUser}
            empty={emptyText}
            caption="Agents logged in now"
            scrollY={false}
          />
        </>
      )}

      <LiveAgentSheet vicidialUser={openUser} onClose={() => openAgent(null)} />
    </div>
  );
}
