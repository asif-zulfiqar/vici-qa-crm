// Time from live-floor readings (Task 05 snapshot rule, pure and tested).
// The worker reads every logged-in agent every 30 seconds. A reading stands for the time until
// the same agent's next reading, if that comes within 2 minutes. A longer gap means the worker
// stopped or the agent logged out: that reading counts nothing. An agent's last reading counts
// nothing either (no next reading). That keeps every total about 30 s accurate, never more.

export const SPAN_MAX_GAP_MS = 2 * 60_000;

export type Reading = {
  vicidialUser: string;
  takenAt: Date;
  status: string;
  pauseCode: string | null;
  campaignId: string | null;
};

/** One reading with the time it stands for: start = takenAt, end = the next reading. */
export type Span = Reading & { end: Date; seconds: number };

/**
 * Builds spans from readings that arrive sorted by agent, then time (the store's order), one
 * reading at a time, so a long range never has to be held in memory. An empty pause code
 * counts as no pause code.
 */
export function createSpanBuilder(onSpan: (span: Span) => void, maxGapMs: number = SPAN_MAX_GAP_MS) {
  let previous: Reading | null = null;
  return {
    add(reading: Reading): void {
      const current = { ...reading, pauseCode: reading.pauseCode || null };
      if (previous && previous.vicidialUser === current.vicidialUser) {
        const gap = current.takenAt.getTime() - previous.takenAt.getTime();
        if (gap > 0 && gap <= maxGapMs) onSpan({ ...previous, end: current.takenAt, seconds: gap / 1000 });
      }
      previous = current;
    },
  };
}

/** All spans of a small set of readings, any order (sorts a copy). */
export function spansOf(readings: readonly Reading[], maxGapMs: number = SPAN_MAX_GAP_MS): Span[] {
  const sorted = [...readings].sort(
    (a, b) => a.vicidialUser.localeCompare(b.vicidialUser) || a.takenAt.getTime() - b.takenAt.getTime(),
  );
  const spans: Span[] = [];
  const builder = createSpanBuilder((span) => spans.push(span), maxGapMs);
  for (const reading of sorted) builder.add(reading);
  return spans;
}

export type Band = {
  status: string;
  pauseCode: string | null;
  campaignId: string | null;
  start: Date;
  end: Date;
  seconds: number;
};

/** Joins one agent's back-to-back spans with the same status, pause code and campaign. */
export function bandsOf(spans: readonly Span[]): Band[] {
  const bands: Band[] = [];
  for (const span of [...spans].sort((a, b) => a.takenAt.getTime() - b.takenAt.getTime())) {
    const last = bands.at(-1);
    if (
      last &&
      last.end.getTime() === span.takenAt.getTime() &&
      last.status === span.status &&
      last.pauseCode === span.pauseCode &&
      last.campaignId === span.campaignId
    ) {
      last.end = span.end;
      last.seconds += span.seconds;
    } else {
      bands.push({
        status: span.status,
        pauseCode: span.pauseCode,
        campaignId: span.campaignId,
        start: span.takenAt,
        end: span.end,
        seconds: span.seconds,
      });
    }
  }
  return bands;
}
