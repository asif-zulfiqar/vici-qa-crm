// Pure checks of the sync health page (Task 05): VICIdial's disposition counts vs ours, gaps
// in the live floor, and whether to show a banner.
import type { DispoCheckDay, DispoCheckRow, SnapshotGap } from "@vici/shared";

/** A status is off when it differs by more than 3 calls AND more than 5% of VICIdial's count. */
export const DISPO_TOLERANCE = { calls: 3, share: 0.05 };

export function dispoRowOk(vicidial: number, ours: number): boolean {
  const difference = Math.abs(ours - vicidial);
  return difference <= DISPO_TOLERANCE.calls || difference <= DISPO_TOLERANCE.share * vicidial;
}

/**
 * One day's check. `vicidial` null = no counts from VICIdial for the day yet (not available,
 * so not a problem). Statuses of both sides, sorted.
 */
export function dispoCheckDay(
  day: string,
  vicidial: ReadonlyMap<string, number> | null,
  ours: ReadonlyMap<string, number>,
  statusNames: ReadonlyMap<string, string | null>,
): DispoCheckDay {
  if (vicidial === null) return { day, available: false, ok: true, rows: [] };
  const statuses = [...new Set([...vicidial.keys(), ...ours.keys()])].sort();
  const rows: DispoCheckRow[] = statuses.map((status) => {
    const v = vicidial.get(status) ?? 0;
    const o = ours.get(status) ?? 0;
    return { status, statusName: statusNames.get(status) ?? null, vicidial: v, ours: o, difference: o - v, ok: dispoRowOk(v, o) };
  });
  return { day, available: true, ok: rows.every((row) => row.ok), rows };
}

/** A stretch longer than this without a successful live-floor run is a gap. */
export const SNAPSHOT_GAP_MS = 2 * 60_000;

/**
 * Today's gaps: from the start of the day to the first successful run, between runs, and from
 * the last run to now, when longer than 2 minutes. `runStarts`: the successful live-floor runs
 * of the day, any order.
 */
export function snapshotGaps(runStarts: readonly Date[], dayStart: Date, now: Date, maxGapMs: number = SNAPSHOT_GAP_MS): SnapshotGap[] {
  const points = [dayStart, ...[...runStarts].sort((a, b) => a.getTime() - b.getTime()), now];
  const gaps: SnapshotGap[] = [];
  for (let i = 1; i < points.length; i++) {
    const start = points[i - 1]!;
    const end = points[i]!;
    const ms = end.getTime() - start.getTime();
    if (ms > maxGapMs) gaps.push({ start: start.toISOString(), end: end.toISOString(), seconds: Math.round(ms / 1000) });
  }
  return gaps;
}

/** Why to show the banner on every page ([] = no banner). */
export function bannerReasons(input: {
  lateJobs: readonly string[];
  lastLiveFloorFailed: boolean;
  dispoCheck: readonly DispoCheckDay[];
}): string[] {
  return [
    ...input.lateJobs.map((job) => `job ${job} is late`),
    ...(input.lastLiveFloorFailed ? ["the last live floor sync failed"] : []),
    ...input.dispoCheck
      .filter((day) => day.available && !day.ok)
      .map((day) => `VICIdial's disposition counts for ${day.day} differ from ours`),
  ];
}
