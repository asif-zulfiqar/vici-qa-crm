// One agent on the live floor, in a drawer (GET /api/live-floor/agents/:user, live_floor.view):
// the latest reading, today's status bands so far and today's totals (from the agent-stats sync,
// every 5 minutes). Refreshed every 30 s while open. The open agent is `?user=` in the URL.
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import type { LiveAgentResponse } from "@vici/shared";
import { StatusBadge } from "@/components/badges";
import { StatusTime } from "@/components/status-time";
import { ErrorState, Spinner } from "@/components/page-state";
import { StatusTimeline } from "@/components/status-timeline";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { agentLabel } from "@/hooks/use-agents";
import { useCan } from "@/hooks/use-can";
import { useNow } from "@/hooks/use-now";
import { api } from "@/lib/api";
import { liveSeconds, minutesOld } from "@/lib/live";
import { agentPath } from "@/lib/nav";
import { formatDuration, formatTimeEt, formatTimePkt } from "@/lib/time";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

function LiveAgentDetail({ data, receivedAt }: { data: LiveAgentResponse; receivedAt: number }) {
  const now = useNow(1000).getTime();
  const canOpenAgent = useCan("agents.view", "agents.view_own");
  const a = data.agent;
  const today = data.today;

  return (
    <div className="grid gap-6 px-4 pb-6">
      {data.stale && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          {data.asOf ? `Data is ${minutesOld(data.asOf, now)} minutes old.` : "No live floor data yet."} This is not the live
          state.
        </p>
      )}

      {a ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label="Status">
            <StatusBadge status={a.status} />
          </Field>
          <Field label="Time in status">
            <StatusTime seconds={liveSeconds(a.secondsInStatus, receivedAt, now, data.stale)} startKnown={a.statusStartKnown} />
          </Field>
          <Field label="Pause code">{a.pauseCode ?? "—"}</Field>
          <Field label="Campaign">{a.campaignId ?? "—"}</Field>
          <Field label="Team">{a.userGroup ?? "—"}</Field>
          <Field label="Calls today">{a.callsToday ?? "—"}</Field>
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">Not logged in right now.</p>
      )}

      <section className="grid gap-2">
        <h3 className="type-section-title">Today so far</h3>
        <StatusTimeline bands={data.bands} calls={[]} />
      </section>

      <section className="grid gap-2">
        <h3 className="type-section-title">Today&apos;s totals</h3>
        {today ? (
          <dl className="grid grid-cols-3 gap-x-4 gap-y-3">
            <Field label="Calls">{today.calls.toLocaleString("en-US")}</Field>
            <Field label="Logged in">
              <span className="tabular-nums">{formatDuration(today.loggedInSec)}</span>
            </Field>
            <Field label="Talk">
              <span className="tabular-nums">{formatDuration(today.talkSec)}</span>
            </Field>
            <Field label="Pause">
              <span className="tabular-nums">{formatDuration(today.pauseSec)}</span>
            </Field>
            <Field label="Wait">
              <span className="tabular-nums">{formatDuration(today.waitSec)}</span>
            </Field>
            <Field label="Dispo + dead">
              <span className="tabular-nums">{formatDuration(today.dispoSec + today.deadSec)}</span>
            </Field>
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">No totals yet today (the agent stats sync runs every 5 minutes).</p>
        )}
      </section>

      {canOpenAgent && (
        <Link to={agentPath(data.vicidialUser)} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          Open the agent&apos;s page (timeline, calls, metrics)
        </Link>
      )}
    </div>
  );
}

export function LiveAgentSheet({ vicidialUser, onClose }: { vicidialUser: string | null; onClose: () => void }) {
  // Keep showing the last agent while the drawer slides closed.
  const [lastUser, setLastUser] = useState(vicidialUser);
  if (vicidialUser !== null && vicidialUser !== lastUser) setLastUser(vicidialUser);
  const shown = vicidialUser ?? lastUser;

  const query = useQuery({
    queryKey: ["live-agent", shown],
    queryFn: ({ signal }) => api.get<LiveAgentResponse>(`/live-floor/agents/${encodeURIComponent(shown ?? "")}`, { signal }),
    enabled: vicidialUser !== null,
    refetchInterval: vicidialUser !== null ? 30_000 : false,
  });
  const data = query.data;

  return (
    <Sheet
      open={vicidialUser !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent side="right" className="w-full gap-4 overflow-x-hidden overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{data ? `Agent ${agentLabel(data)}` : `Agent ${shown ?? ""}`}</SheetTitle>
          <SheetDescription>
            {data?.asOf
              ? `Data as of ${formatTimeEt(data.asOf, true)} · ${formatTimePkt(data.asOf)} · refreshes every 30 s`
              : "Live state of one agent"}
          </SheetDescription>
        </SheetHeader>
        {query.isPending && (
          <div className="px-4">
            <Spinner />
          </div>
        )}
        {query.isError && (
          <div className="px-4">
            <ErrorState error={query.error} title="Could not load the agent" onRetry={() => void query.refetch()} />
          </div>
        )}
        {data && <LiveAgentDetail data={data} receivedAt={query.dataUpdatedAt} />}
      </SheetContent>
    </Sheet>
  );
}
