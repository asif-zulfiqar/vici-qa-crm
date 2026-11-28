// Live floor numbers between two refreshes. Pure, tested.

/**
 * Time in status shown now. The API gives the seconds at its newest reading; we count on from
 * the moment this browser received them (not from `asOf`, so a wrong PC clock cannot add or
 * remove time). When the data is stale we do not count: the agent's real status is unknown.
 */
export function liveSeconds(secondsInStatus: number, receivedAtMs: number, nowMs: number, stale: boolean): number {
  if (stale) return secondsInStatus;
  return secondsInStatus + Math.max(0, Math.floor((nowMs - receivedAtMs) / 1000));
}

/** How old the data is, in whole minutes (at least 1), for "data is X minutes old". */
export function minutesOld(asOfIso: string, nowMs: number): number {
  return Math.max(1, Math.floor((nowMs - Date.parse(asOfIso)) / 60_000));
}
