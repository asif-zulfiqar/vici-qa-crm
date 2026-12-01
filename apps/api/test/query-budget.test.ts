// How many database calls each busy route makes (the dashboard asks every 30-60 s, and every
// call is a round trip of ~200 ms to Supabase). A change that adds calls fails here.
import { describe, expect, it } from "vitest";
import { parseSyncRunRow, type ReadStore } from "../src/services/read-store";
import { createFakeStore, emptyData, type FakeData } from "./fake-store";
import { ids, NOW, testApp, tokenFor } from "./fakes";
import { serve } from "./http";

/** The fake store, counting every method call. */
function countingStore(data: FakeData) {
  const store = createFakeStore(data);
  const calls: string[] = [];
  const counted = new Proxy(store, {
    get(target, name, receiver) {
      const value = Reflect.get(target, name, receiver);
      return typeof value === "function"
        ? (...args: unknown[]) => {
            calls.push(String(name));
            return value.apply(target, args);
          }
        : value;
    },
  }) as ReadStore;
  return { store: counted, calls };
}

function data(): FakeData {
  const d = emptyData();
  d.agents = [{ vicidialUser: "1004", fullName: "1004", userGroup: "alpha", active: true, lastSeenAt: NOW }];
  d.snapshots = [
    { vicidialUser: "1004", takenAt: new Date("2026-11-25T15:29:00Z"), campaignId: "MAIN", status: "READY", pauseCode: null, callsToday: 1 },
    { vicidialUser: "1004", takenAt: new Date("2026-11-25T15:29:30Z"), campaignId: "MAIN", status: "READY", pauseCode: null, callsToday: 1 },
  ];
  d.syncRuns = [
    { id: 1, job: "live-floor", startedAt: new Date("2026-11-25T15:29:30Z"), finishedAt: new Date("2026-11-25T15:29:31Z"), status: "success", rowsWritten: 1, error: null, notes: null },
  ];
  return d;
}

async function measure(path: string) {
  const { store, calls } = countingStore(data());
  const app = testApp({ store }, data());
  const call = await serve(app.app);
  const res = await call(path, { token: tokenFor(ids.manager) });
  expect(res.status).toBe(200);
  return { calls, accessQueries: app.tables.accessQueries };
}

describe("database calls per request", () => {
  it("every request: ONE access query (profile, role, permissions and overrides together)", async () => {
    const me = await measure("/api/me");
    expect(me).toEqual({ calls: [], accessQueries: 1 });
  });

  it("sync health: 7 calls, all at once (was 2 per job + 6)", async () => {
    const { calls } = await measure("/api/sync/health");
    expect(calls.sort()).toEqual(
      ["callStatusCounts", "callStatusCounts", "dispoCounts", "latestRuns", "latestRuns", "runStarts", "statusNames"].sort(),
    );
  });

  it("live floor: 4 calls in two rounds; live alerts: one more for the settings", async () => {
    const floor = await measure("/api/live-floor");
    expect(floor.calls.sort()).toEqual(["agents", "lastSuccess", "latestSnapshotAt", "snapshots"]);
    const alerts = await measure("/api/alerts/live");
    expect(alerts.calls.sort()).toEqual(["agents", "lastSuccess", "latestSnapshotAt", "settingValues", "snapshots"]);
  });
});

describe("parseSyncRunRow (the raw DISTINCT ON query's rows)", () => {
  const good = {
    id: 7,
    job: "calls",
    startedAt: new Date("2026-11-25T15:00:00.000Z"),
    finishedAt: null,
    status: "success",
    rowsWritten: 3,
    error: null,
    notes: null,
  };

  it("takes Date or ISO text for the times, and number-like ids", () => {
    expect(parseSyncRunRow(good)).toEqual(good);
    expect(
      parseSyncRunRow({ ...good, id: "7", startedAt: "2026-11-25T15:00:00.000Z", finishedAt: "2026-11-25T15:00:05.000Z" }),
    ).toEqual({ ...good, finishedAt: new Date("2026-11-25T15:00:05.000Z") });
  });

  it("refuses an unknown status, a bad time or a missing field", () => {
    for (const bad of [null, { ...good, status: "done" }, { ...good, startedAt: "yesterday" }, { ...good, job: undefined }, { ...good, id: 1.5 }]) {
      expect(() => parseSyncRunRow(bad), JSON.stringify(bad)).toThrow("unexpected row");
    }
  });
});
