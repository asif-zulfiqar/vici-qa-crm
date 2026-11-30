// Who is logged in now, their status and for how long: one function for the live floor, one
// agent's live view and the live alerts, so all three follow the same rules (lib/live-floor.ts).
import type { LiveFloorAgent } from "@vici/shared";
import { isStale, liveFloorAsOf, secondsInStatus, STATUS_LOOKBACK_MS } from "../lib/live-floor";
import type { ReadStore } from "./read-store";

export type LiveFloor = { asOf: Date | null; stale: boolean; agents: LiveFloorAgent[] };

/** `users`: the agents the caller may see (null = all, [] = none). Agents by user id. */
export async function loadLiveFloor(store: ReadStore, users: string[] | null, now: Date): Promise<LiveFloor> {
  const [newest, lastRun] = await Promise.all([store.latestSnapshotAt(), store.lastSuccess("live-floor")]);
  const { asOf, floorIsEmpty } = liveFloorAsOf(newest, lastRun);

  let agents: LiveFloorAgent[] = [];
  if (newest && !floorIsEmpty && users?.length !== 0) {
    // Every reading of one run has the same time: the newest run's readings = who is logged in.
    const current = await store.snapshots(users, newest, newest);
    const loggedIn = current.map((s) => s.vicidialUser);
    const [history, info] = await Promise.all([
      store.snapshots(loggedIn, new Date(newest.getTime() - STATUS_LOOKBACK_MS), newest),
      store.agents(loggedIn),
    ]);
    const infoOf = new Map(info.map((a) => [a.vicidialUser, a]));
    agents = current
      .map((s) => ({
        vicidialUser: s.vicidialUser,
        fullName: infoOf.get(s.vicidialUser)?.fullName ?? null,
        userGroup: infoOf.get(s.vicidialUser)?.userGroup ?? null,
        campaignId: s.campaignId,
        status: s.status,
        pauseCode: s.pauseCode || null,
        callsToday: s.callsToday,
        secondsInStatus: secondsInStatus(history.filter((h) => h.vicidialUser === s.vicidialUser)),
      }))
      .sort((a, b) => a.vicidialUser.localeCompare(b.vicidialUser));
  }
  return { asOf, stale: isStale(asOf, now), agents };
}
