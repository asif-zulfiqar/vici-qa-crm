// Live floor alerts (Task 05): GET /api/alerts/live every 30 s lists agents paused, waiting
// (READY) or in DISPO for longer than the settings allow (Settings: alerts.*). A banner lists
// them, longest over first; a short sound plays when a new one appears and "Sound on" is set.
// Time over the limit counts up between refreshes, but not while the data is stale.
import { useEffect, useRef } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { LiveAlert, LiveAlertsResponse } from "@vici/shared";
import { Bell, BellRing, Volume2, VolumeX } from "lucide-react";
import { StatusTime } from "@/components/status-time";
import { Button } from "@/components/ui/button";
import { agentLabel } from "@/hooks/use-agents";
import { useAlertSound } from "@/hooks/use-alert-sound";
import { useNow } from "@/hooks/use-now";
import { ALERT_KIND_LABEL, alertKey, newAlertKeys } from "@/lib/alerts";
import { api, errorMessage } from "@/lib/api";
import { liveSeconds } from "@/lib/live";
import { cn } from "@/lib/utils";

const ALERTS_REFRESH_MS = 30_000;

/** 900 -> "15 min" */
const minutes = (sec: number) => `${Math.round(sec / 60)} min`;

const limitsText = (limits: LiveAlertsResponse["limits"]) =>
  `Limits: paused ${minutes(limits.pause)}, waiting ${minutes(limits.wait)}, in DISPO ${minutes(limits.dispo)}.`;

/** A clear on/off button for the alert sound (pressed = on). */
function SoundToggle({ sound }: { sound: ReturnType<typeof useAlertSound> }) {
  if (!sound.supported) return null;
  return (
    <div className="flex items-center gap-2">
      {sound.blocked && <span className="text-xs text-muted-foreground">Click anywhere on the page to allow sound</span>}
      <Button
        variant={sound.soundOn ? "secondary" : "outline"}
        size="sm"
        aria-pressed={sound.soundOn}
        onClick={() => sound.setSoundOn(!sound.soundOn)}
        title="A short beep when a new alert appears"
      >
        {sound.soundOn ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}
        {sound.soundOn ? "Sound on" : "Sound off"}
      </Button>
    </div>
  );
}

export function LiveAlerts({ team, onOpenAgent }: { team: string; onOpenAgent: (vicidialUser: string) => void }) {
  const sound = useAlertSound();
  const now = useNow(1000).getTime();
  const query = useQuery({
    queryKey: ["alerts-live", team],
    queryFn: ({ signal }) => api.get<LiveAlertsResponse>("/alerts/live", { query: { team }, signal }),
    refetchInterval: ALERTS_REFRESH_MS,
    refetchIntervalInBackground: true,
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  const stale = data?.stale ?? false;
  const receivedAt = query.dataUpdatedAt;

  // Beep once per refresh that brings an alert that was not there before (not on first load).
  const seen = useRef<{ team: string; keys: Set<string> } | null>(null);
  const { beep } = sound;
  const placeholder = query.isPlaceholderData;
  useEffect(() => {
    // Placeholder data is the previous team's answer while the new team loads: not new alerts.
    if (!data || placeholder) return;
    const previous = seen.current && seen.current.team === team ? seen.current.keys : null;
    const fresh = newAlertKeys(previous, data.alerts);
    seen.current = { team, keys: new Set(data.alerts.map(alertKey)) };
    if (fresh.length > 0 && !data.stale) beep();
  }, [data, placeholder, team, beep]);

  const over = (a: LiveAlert) => liveSeconds(a.secondsInStatus, receivedAt, now, stale);
  const alerts = data?.alerts ?? [];

  return (
    <section
      aria-label="Live alerts"
      className={cn(
        "mb-4 grid gap-3 rounded-xl border p-3 shadow-xs",
        alerts.length > 0
          ? "border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-100"
          : "bg-card",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="status" className="flex min-w-0 items-center gap-2 text-sm">
          {alerts.length > 0 ? (
            <>
              <BellRing className="size-4 shrink-0" aria-hidden />
              <span className="font-semibold">
                {alerts.length === 1 ? "1 agent over a limit" : `${alerts.length} agents over a limit`}
              </span>
              {stale && <span>(data is old, not counting)</span>}
            </>
          ) : (
            <>
              <Bell className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="text-muted-foreground">
                {query.isError && !data
                  ? `Alerts are not available: ${errorMessage(query.error)}`
                  : data
                    ? "No alerts right now."
                    : "Loading alerts…"}
              </span>
            </>
          )}
        </div>
        <SoundToggle sound={sound} />
      </div>
      {alerts.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {alerts.map((a) => (
            <li key={alertKey(a)} className="max-w-full">
              <button
                type="button"
                onClick={() => onOpenAgent(a.vicidialUser)}
                className="flex max-w-full flex-wrap items-baseline gap-x-1.5 rounded-lg border border-rose-300 bg-background/80 px-2.5 py-1.5 text-left text-sm shadow-xs hover:bg-background dark:border-rose-800"
              >
                <span className="truncate font-medium">{agentLabel(a)}</span>
                <span className="text-current/80">
                  {ALERT_KIND_LABEL[a.kind]}
                  {a.pauseCode ? ` ${a.pauseCode}` : ""}
                </span>
                <StatusTime plain seconds={over(a)} startKnown={a.statusStartKnown} className="font-semibold" />
                <span className="text-xs text-current/70 tabular-nums">limit {minutes(a.limitSec)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {data && <p className="text-xs text-muted-foreground">{limitsText(data.limits)}</p>}
    </section>
  );
}
