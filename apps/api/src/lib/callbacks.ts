// Which callbacks are open, and in which list (Task 05, pure and tested).
// A callback is open while VICIdial has not closed it (status INACTIVE) and the lead is still
// CALLBK. Our lead status can be a little old (it comes with the syncs); unknown = still open.
import type { CallbackState } from "@vici/shared";

/** How far back the "missed" list looks. */
export const MISSED_LOOKBACK_DAYS = 30;

export function callbackState(
  callback: { callbackAt: Date; status: string | null },
  leadStatus: string | null,
  now: Date,
  endOfToday: Date,
): CallbackState | null {
  if ((callback.status ?? "").toUpperCase() === "INACTIVE") return null;
  if (leadStatus !== null && leadStatus !== "CALLBK") return null;
  if (callback.callbackAt >= endOfToday) return "upcoming";
  if (callback.callbackAt >= now) return "due_today";
  return "missed";
}
