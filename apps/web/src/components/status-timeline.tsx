// An agent's day as a strip: one coloured band per stretch in a status (from the live floor
// readings) and, above it, one mark per call (start and length). Hover shows the details; a call
// mark can open the call. Times are US Eastern. Status colours are the same as the badges.
import type { StatusBand, TimelineCall } from "@vici/shared";
import { formatHourEt, formatLength, formatTimeEt } from "@/lib/time";
import { statusTone, TONE_FILL, TONE_LABEL, type StatusTone } from "@/lib/status";
import { hourTicks, positionPct, spanPct, timelineWindow } from "@/lib/timeline";
import { cn } from "@/lib/utils";

function bandTitle(b: StatusBand): string {
  const what = b.pauseCode ? `${b.status} · ${b.pauseCode}` : b.status;
  return `${what}: ${formatTimeEt(b.start)} – ${formatTimeEt(b.end)} (${formatLength(b.seconds)})${b.campaignId ? ` · ${b.campaignId}` : ""}`;
}

function callTitle(c: TimelineCall): string {
  const status = c.status ? ` · ${c.status}${c.statusName && c.statusName !== c.status ? ` (${c.statusName})` : ""}` : "";
  const outcome = c.outcome ? ` · ${c.outcome.name}` : "";
  return `Call at ${formatTimeEt(c.startedAt, true)} · ${formatLength(c.durationSec)}${status}${outcome}`;
}

export function StatusTimeline({
  bands,
  calls,
  onOpenCall,
}: {
  bands: readonly StatusBand[];
  calls: readonly TimelineCall[];
  /** When given, a call mark opens the call. */
  onOpenCall?: (recordingId: string) => void;
}) {
  const win = timelineWindow(bands, calls);
  if (!win) {
    return <p className="py-6 text-center text-sm text-muted-foreground">No readings or calls on this day.</p>;
  }
  const ticks = hourTicks(win);
  const tones = [...new Set(bands.map((b) => statusTone(b.status)))] as StatusTone[];

  return (
    <div className="grid gap-2">
      <div className="relative">
        {/* Calls: a thin mark per call, as wide as the call. */}
        <div className="relative h-5" aria-label={`${calls.length} calls`}>
          {calls.map((c) => {
            const start = Date.parse(c.startedAt);
            const { left, width } = spanPct(win, start, start + (c.durationSec ?? 0) * 1000);
            const title = callTitle(c);
            const style = { left: `${left}%`, width: `max(${width}%, 3px)` };
            return onOpenCall ? (
              <button
                key={c.recordingId}
                type="button"
                title={title}
                aria-label={title}
                onClick={() => onOpenCall(c.recordingId)}
                className="absolute top-1 h-3 rounded-sm bg-foreground/70 hover:bg-primary focus-visible:bg-primary focus-visible:outline-2 focus-visible:outline-ring"
                style={style}
              />
            ) : (
              <span key={c.recordingId} title={title} className="absolute top-1 h-3 rounded-sm bg-foreground/70" style={style} />
            );
          })}
        </div>

        {/* Status bands. */}
        <div className="relative h-8 overflow-hidden rounded-md bg-muted">
          {bands.map((b) => {
            const { left, width } = spanPct(win, Date.parse(b.start), Date.parse(b.end));
            return (
              <span
                key={`${b.start}-${b.status}`}
                title={bandTitle(b)}
                className={cn("absolute inset-y-0 border-r-2 border-card", TONE_FILL[statusTone(b.status)])}
                style={{ left: `${left}%`, width: `${width}%` }}
              />
            );
          })}
        </div>

        {/* Hour ticks. */}
        <div className="relative mt-1 h-4 text-[11px] text-muted-foreground tabular-nums">
          {ticks.map((t, i) => (
            <span
              key={t}
              className={cn(
                "absolute -translate-x-1/2 whitespace-nowrap",
                i === 0 && "translate-x-0",
                i === ticks.length - 1 && "-translate-x-full",
              )}
              style={{ left: `${positionPct(win, t)}%` }}
            >
              {formatHourEt(new Date(t))}
            </span>
          ))}
        </div>
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {tones.map((tone) => (
          <li key={tone} className="flex items-center gap-1.5">
            <span className={cn("size-2.5 rounded-[3px]", TONE_FILL[tone])} aria-hidden />
            {TONE_LABEL[tone]}
          </li>
        ))}
        {calls.length > 0 && (
          <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-1 rounded-sm bg-foreground/70" aria-hidden />
            Call ({calls.length})
          </li>
        )}
        <li>Times US Eastern.</li>
      </ul>
    </div>
  );
}
