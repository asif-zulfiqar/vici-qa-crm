// Who is logged in now, their status and for how long: one function for the live floor, one
// agent's live view and the live alerts, so all three follow the same rules (lib/live-floor.ts).
// Two rounds of queries: (newest reading, last successful run, agent names) together, then the
// readings of the last 8 hours, which also tell who is logged in now (the newest run's readings).
import type { LiveFloorAgent } from "@vici/shared";
import { isStale, liveFloorAsOf, statusSince, STATUS_LOOKBACK_MS } from "../lib/live-floor";
import type { ReadStore } from "./read-store";

export type LiveFloor = { asOf: Date | null; stale: boolean; agents: LiveFloorAgent[] };

/** `users`: the agents the caller may see (null = all, [] = none). Agents by user id. */
export async function loadLiveFloor(store: ReadStore, users: string[] | null, now: Date): Promise<LiveFloor> {
  if (users?.length === 0) {
    const [newest, lastRun] = await Promise.all([store.latestSnapshotAt(), store.lastSuccess("live-floor")]);
    const { asOf } = liveFloorAsOf(newest, lastRun);
    return { asOf, stale: isStale(asOf, now), agents: [] };
  }
  const [newest, lastRun, info] = await Promise.all([
    store.latestSnapshotAt(),
    store.lastSuccess("live-floor"),
    store.agents(users),
  ]);
  const { asOf, floorIsEmpty } = liveFloorAsOf(newest, lastRun);

  let agents: LiveFloorAgent[] = [];
  if (newest && !floorIsEmpty) {
    const history = await store.snapshots(users, new Date(newest.getTime() - STATUS_LOOKBACK_MS), newest);
    // Every reading of one run has the same time: the newest run's readings = who is logged in.
    const current = history.filter((s) => s.takenAt.getTime() === newest.getTime());
    const infoOf = new Map(info.map((a) => [a.vicidialUser, a]));
    agents = current
      .map((s) => {
        const since = statusSince(history.filter((h) => h.vicidialUser === s.vicidialUser));
        return {
          vicidialUser: s.vicidialUser,
          fullName: infoOf.get(s.vicidialUser)?.fullName ?? null,
          userGroup: infoOf.get(s.vicidialUser)?.userGroup ?? null,
          campaignId: s.campaignId,
          status: s.status,
          pauseCode: s.pauseCode || null,
          callsToday: s.callsToday,
          secondsInStatus: since.seconds,
          statusStartKnown: since.startKnown,
        };
      })
      .sort((a, b) => a.vicidialUser.localeCompare(b.vicidialUser));
  }
  return { asOf, stale: isStale(asOf, now), agents };
}
