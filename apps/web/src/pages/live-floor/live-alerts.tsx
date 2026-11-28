// Live floor alerts (Task 05): GET /api/alerts/live every 30 s lists agents paused, waiting
// (READY) or in DISPO for longer than the settings allow (Settings: alerts.*). A banner lists
// them, longest over first; a short sound plays when a new one appears and "Sound on" is set.
// Time over the limit counts up between refreshes, but not while the data is stale.
import { useEffect, useRef } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { LiveAlert, LiveAlertsResponse } from "@vici/shared";
import { BellRing, Volume2, VolumeX } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { agentLabel } from "@/hooks/use-agents";
import { useAlertSound } from "@/hooks/use-alert-sound";
import { useNow } from "@/hooks/use-now";
import { ALERT_KIND_LABEL, alertKey, newAlertKeys } from "@/lib/alerts";
import { api, errorMessage } from "@/lib/api";
import { liveSeconds } from "@/lib/live";
import { formatLength } from "@/lib/time";

const ALERTS_REFRESH_MS = 30_000;

/** 900 -> "15 min" */
const minutes = (sec: number) => `${Math.round(sec / 60)} min`;

const limitsText = (limits: LiveAlertsResponse["limits"]) =>
  `Limits: paused ${minutes(limits.pause)}, waiting ${minutes(limits.wait)}, in DISPO ${minutes(limits.dispo)}.`;

function SoundToggle({ sound }: { sound: ReturnType<typeof useAlertSound> }) {
  if (!sound.supported) return null;
  return (
    <label className="flex items-center gap-2 text-sm">
      {sound.soundOn ? <Volume2 className="size-4" aria-hidden /> : <VolumeX className="size-4 text-muted-foreground" aria-hidden />}
      <Switch checked={sound.soundOn} onCheckedChange={sound.setSoundOn} aria-label="Sound for new alerts" />
      <span>Sound on</span>
      {sound.blocked && <span className="text-xs text-muted-foreground">(click anywhere on the page to allow sound)</span>}
    </label>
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
    <div className="mb-4 grid gap-2">
      {alerts.length > 0 && (
        <div
          role="status"
          className="grid gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-100"
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <BellRing className="size-4" aria-hidden />
            {alerts.length === 1 ? "1 agent over a limit" : `${alerts.length} agents over a limit`}
            {stale && <span className="font-normal">(data is old, not counting)</span>}
          </div>
          <ul className="flex flex-wrap gap-2">
            {alerts.map((a) => (
              <li key={alertKey(a)}>
                <button
                  type="button"
                  onClick={() => onOpenAgent(a.vicidialUser)}
                  className="rounded-md border border-rose-300 bg-background/70 px-2 py-1 text-left text-sm hover:bg-background dark:border-rose-800"
                >
                  <span className="font-medium">{agentLabel(a)}</span>
                  <span className="text-current/80">
                    {" "}
                    · {ALERT_KIND_LABEL[a.kind]}
                    {a.pauseCode ? ` ${a.pauseCode}` : ""} ·{" "}
                  </span>
                  <span className="font-semibold tabular-nums">{formatLength(over(a))}</span>
                  <span className="text-xs text-current/70 tabular-nums"> (limit {minutes(a.limitSec)})</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>
          {query.isError && !data
            ? `Alerts are not available: ${errorMessage(query.error)}`
            : data
              ? alerts.length === 0
                ? `No alerts. ${limitsText(data.limits)}`
                : limitsText(data.limits)
              : "Loading alerts…"}
        </span>
        <SoundToggle sound={sound} />
      </div>
    </div>
  );
}
