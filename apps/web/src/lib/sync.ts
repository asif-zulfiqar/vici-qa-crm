// Which sync jobs need attention, from GET /api/sync/health. Pure, tested.
import type { SyncHealthResponse } from "@vici/shared";

export type SyncProblem = {
  job: string;
  /** The last run failed. */
  failed: boolean;
  /** No success for more than 3 intervals (or never). */
  late: boolean;
};

export function syncProblems(health: SyncHealthResponse): SyncProblem[] {
  return health.jobs
    .map((job) => ({ job: job.job, failed: job.lastRun?.status === "failed", late: job.late }))
    .filter((p) => p.failed || p.late);
}

export const SYNC_RUN_STATUSES = ["running", "success", "failed"] as const;

/** A job's interval in words: "30 s", "10 min", "6 h", "1 day". */
export function formatInterval(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86_400) return `${Math.round(s / 3600)} h`;
  const days = Math.round(s / 86_400);
  return days === 1 ? "1 day" : `${days} days`;
}

/** "just now", "45 s ago", "12 min ago", "3 h ago", "2 days ago". */
export function formatAgo(iso: string, nowMs: number): string {
  const s = Math.floor((nowMs - Date.parse(iso)) / 1000);
  if (s < 5) return "just now";
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  const days = Math.floor(s / 86_400);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

/** Seconds a run took; null while it is still running. */
export function runDurationSec(run: { startedAt: string; finishedAt: string | null }): number | null {
  if (!run.finishedAt) return null;
  return Math.max(0, Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000));
}

/** "live-floor (late), calls (failed)" */
export function describeSyncProblems(problems: SyncProblem[]): string {
  return problems
    .map((p) => `${p.job} (${[p.failed && "failed", p.late && "late"].filter(Boolean).join(", ")})`)
    .join(", ");
}
