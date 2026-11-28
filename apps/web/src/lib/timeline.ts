// Geometry of an agent's day timeline: which stretch of time to draw, where a moment sits on
// it (0..100 %), and the hour ticks. Eastern hours start on whole UTC hours (the offset is a
// whole number of hours), so rounding to UTC hours gives Eastern hour lines. Pure, tested.

const HOUR_MS = 3_600_000;

export type TimelineWindow = { startMs: number; endMs: number };

/**
 * The stretch to draw: from the hour before the first band or call to the hour after the last
 * one (a call ends at its start + length). null when there is nothing to draw.
 */
export function timelineWindow(
  bands: readonly { start: string; end: string }[],
  calls: readonly { startedAt: string; durationSec: number | null }[],
): TimelineWindow | null {
  const times: number[] = [];
  for (const b of bands) times.push(Date.parse(b.start), Date.parse(b.end));
  for (const c of calls) {
    const start = Date.parse(c.startedAt);
    times.push(start, start + Math.max(0, c.durationSec ?? 0) * 1000);
  }
  const valid = times.filter(Number.isFinite);
  if (valid.length === 0) return null;
  const startMs = Math.floor(Math.min(...valid) / HOUR_MS) * HOUR_MS;
  let endMs = Math.ceil(Math.max(...valid) / HOUR_MS) * HOUR_MS;
  if (endMs <= startMs) endMs = startMs + HOUR_MS;
  return { startMs, endMs };
}

/** Where a moment sits on the window, 0..100 (clamped). */
export function positionPct(window: TimelineWindow, ms: number): number {
  const pct = ((ms - window.startMs) / (window.endMs - window.startMs)) * 100;
  return Math.min(100, Math.max(0, pct));
}

/** Left edge and width (both %) of a stretch of time; at least a hairline wide. */
export function spanPct(window: TimelineWindow, startMs: number, endMs: number): { left: number; width: number } {
  const left = positionPct(window, startMs);
  const right = positionPct(window, Math.max(startMs, endMs));
  return { left, width: Math.max(0.15, right - left) };
}

/** Hour lines: every hour up to 12 hours shown, every 2 hours up to 24, else every 3. */
export function hourTicks(window: TimelineWindow): number[] {
  const hours = (window.endMs - window.startMs) / HOUR_MS;
  const step = (hours <= 12 ? 1 : hours <= 24 ? 2 : 3) * HOUR_MS;
  const ticks: number[] = [];
  for (let t = window.startMs; t <= window.endMs; t += step) ticks.push(t);
  return ticks;
}
