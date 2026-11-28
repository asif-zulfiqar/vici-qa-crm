// Agent status, sync run status and outcome category badges, the same everywhere.
import type { ReactNode } from "react";
import { Check } from "lucide-react";
import type { OutcomeRef, SyncRunStatus } from "@vici/shared";
import { safeHexColor, statusTone, TONE_BADGE, type StatusTone } from "@/lib/status";
import { cn } from "@/lib/utils";

function ToneBadge({ tone, children, title }: { tone: StatusTone; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
        TONE_BADGE[tone],
      )}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {children}
    </span>
  );
}

/** A VICIdial agent status (READY, INCALL, PAUSED, DISPO, DEAD, ...). */
export function StatusBadge({ status }: { status: string }) {
  return <ToneBadge tone={statusTone(status)}>{status}</ToneBadge>;
}

const RUN_TONE: Record<SyncRunStatus, StatusTone> = { success: "incall", running: "waiting", failed: "dead" };

export function RunStatusBadge({ status }: { status: SyncRunStatus }) {
  return <ToneBadge tone={RUN_TONE[status]}>{status}</ToneBadge>;
}

export function FlagBadge({ tone, children, title }: { tone: StatusTone; children: ReactNode; title?: string }) {
  return (
    <ToneBadge tone={tone} title={title}>
      {children}
    </ToneBadge>
  );
}

/** A business outcome category, in the colour the admin chose (neutral when none). */
export function OutcomeBadge({ outcome }: { outcome: OutcomeRef | null }) {
  if (!outcome) return <span className="text-xs text-muted-foreground">Not mapped</span>;
  const color = safeHexColor(outcome.color);
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap"
      style={
        color
          ? {
              borderColor: `color-mix(in oklab, ${color} 45%, transparent)`,
              backgroundColor: `color-mix(in oklab, ${color} 12%, transparent)`,
            }
          : undefined
      }
      title={outcome.isSuccess ? `${outcome.name} (counts as a success)` : outcome.name}
    >
      <span className="size-1.5 rounded-full bg-muted-foreground" style={color ? { backgroundColor: color } : undefined} aria-hidden />
      {outcome.name}
      {outcome.isSuccess && <Check className="size-3" aria-label="success" />}
    </span>
  );
}
