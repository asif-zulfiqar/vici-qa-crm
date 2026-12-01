// Live floor numbers between two refreshes. Pure, tested.
import { formatLength } from "./time";

/**
 * Time in status shown now. The API gives the seconds at its newest reading; we count on from
 * the moment this browser received them (not from `asOf`, so a wrong PC clock cannot add or
 * remove time). When the data is stale we do not count: the agent's real status is unknown.
 */
export function liveSeconds(secondsInStatus: number, receivedAtMs: number, nowMs: number, stale: boolean): number {
  if (stale) return secondsInStatus;
  return secondsInStatus + Math.max(0, Math.floor((nowMs - receivedAtMs) / 1000));
}

/** Why a time in status has a "+": the readings before it are missing. */
export const UNKNOWN_START_HINT = "At least this long: the worker was not running before.";

/**
 * Time in status as "m:ss", with a "+" when the API does not know when the status started
 * (`statusStartKnown` false): the agent was in it at least this long ("38:01+").
 */
export function formatStatusTime(seconds: number, startKnown: boolean): string {
  return `${formatLength(seconds)}${startKnown ? "" : "+"}`;
}

/** How old the data is, in whole minutes (at least 1), for "data is X minutes old". */
export function minutesOld(asOfIso: string, nowMs: number): number {
  return Math.max(1, Math.floor((nowMs - Date.parse(asOfIso)) / 60_000));
}
