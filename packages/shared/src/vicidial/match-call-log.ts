// Finds the disposition of a recorded call.
// recording_lookup gives the recording (user, start time, phone from the file name) but not how
// the call ended. phone_number_log gives every call to a number with its call_status. The
// matching log row has the same user and phone and a call_date inside a window around the
// recording start: by default 0-60 seconds AFTER it (example: recording 10:27:36, log row
// 10:27:44). If several rows match, the closest one wins (on a tie, the later row).
// The worker passes its window from config.ts (outcomes.matchBeforeSec / matchAfterSec).

/** Seconds before and after the recording start a log row may be. */
export type MatchWindow = { beforeSec: number; afterSec: number };

export const DEFAULT_MATCH_WINDOW: MatchWindow = { beforeSec: 0, afterSec: 60 };

export type RecordingForMatch = {
  user: string;
  startedAt: Date;
  phone: string | null;
};

export type LogRowForMatch = {
  user: string;
  phoneNumber: string;
  callDate: Date;
  callStatus: string | null;
  /** null when VICIdial left length_in_sec empty. */
  lengthSec: number | null;
  hangupReason: string | null;
  listId?: string | null;
};

export type CallLogMatch = {
  callStatus: string | null;
  lengthSec: number | null;
  hangupReason: string | null;
  listId: string | null;
  callDate: Date;
  /** Log row time minus recording start, in seconds; negative = the row is earlier. */
  delaySec: number;
};

/** Last 10 digits, so "15550100001" and "5550100001" are the same US number. */
export function samePhone(a: string, b: string): boolean {
  const digitsA = a.replace(/\D/g, "").slice(-10);
  const digitsB = b.replace(/\D/g, "").slice(-10);
  return digitsA !== "" && digitsA === digitsB;
}

export function matchCallLog(
  recording: RecordingForMatch,
  logRows: readonly LogRowForMatch[],
  window: MatchWindow = DEFAULT_MATCH_WINDOW,
): CallLogMatch | null {
  if (!recording.phone) return null;
  const start = recording.startedAt.getTime();
  const earliest = -window.beforeSec * 1000;
  const latest = window.afterSec * 1000;

  let best: { row: LogRowForMatch; delay: number } | null = null;
  for (const row of logRows) {
    if (row.user !== recording.user || !samePhone(row.phoneNumber, recording.phone)) continue;
    const delay = row.callDate.getTime() - start;
    if (delay < earliest || delay > latest) continue;
    const closer = !best || Math.abs(delay) < Math.abs(best.delay);
    const tieButLater = best !== null && Math.abs(delay) === Math.abs(best.delay) && delay > best.delay;
    if (closer || tieButLater) best = { row, delay };
  }
  if (!best) return null;

  return {
    callStatus: best.row.callStatus,
    lengthSec: best.row.lengthSec,
    hangupReason: best.row.hangupReason,
    listId: best.row.listId ?? null,
    callDate: best.row.callDate,
    delaySec: best.delay / 1000,
  };
}
