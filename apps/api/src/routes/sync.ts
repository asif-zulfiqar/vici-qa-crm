// Sync health (R23, Task 05).
//   GET /api/sync/health                         SyncHealthResponse: per job last run, last
//                                                success, `late` (intervals from @vici/shared,
//                                                the same list the worker uses); dispoCheck
//                                                (VICIdial's disposition counts vs ours, today
//                                                and yesterday), today's live-floor gaps, and
//                                                whether to show a banner on every page
//   GET /api/sync/runs?job=&status=&page=&pageSize=   SyncRunsResponse, newest first
//                                                (format=csv with reports.export: every run of
//                                                the filter, at most 50,000)
// Errors and notes in sync_runs are already cleaned by the worker (no secrets, no phones).
import { z } from "zod";
import {
  previousVicidialDate,
  SYNC_JOB_NAMES,
  syncJobIntervalsMs,
  toVicidialDate,
  vicidialDayRange,
  type SyncHealthResponse,
  type SyncRun,
  type SyncRunsResponse,
} from "@vici/shared";
import { bannerReasons, dispoCheckDay, snapshotGaps } from "../lib/health-checks";
import { csvFileName, MAX_CSV_ROWS, sendCsv, timeCells, timeHeader } from "../lib/csv";
import { wantsCsv } from "../lib/export";
import { isLate } from "../lib/sync-lateness";
import { iso, isoOrNull, pageFields, pageWindow, text } from "../lib/query";
import type { RouteRegistrar } from "../http/route";
import { parseInput } from "../http/validate";
import type { DispoCountRecord, SyncRunRecord } from "../services/read-store";
import type { DataDeps } from "./data-deps";

const runsQuery = z.object({
  job: text.optional(),
  status: z.enum(["running", "success", "failed"]).optional(),
  ...pageFields,
});

const presentRun = (run: SyncRunRecord): SyncRun => ({
  ...run,
  startedAt: iso(run.startedAt),
  finishedAt: isoOrNull(run.finishedAt),
});

/** VICIdial's counts of one day, summed over every campaign; null when it has none for the day. */
function vicidialCounts(rows: DispoCountRecord[], day: string): Map<string, number> | null {
  const ofDay = rows.filter((row) => row.statDate === day);
  if (ofDay.length === 0) return null;
  const counts = new Map<string, number>();
  for (const row of ofDay) counts.set(row.status, (counts.get(row.status) ?? 0) + row.count);
  return counts;
}

export function syncRoutes(r: RouteRegistrar, { store, now }: DataDeps): void {
  r.get("/sync/health", "sync.view", async (_req, res) => {
    const at = now();
    const today = toVicidialDate(at);
    const yesterday = previousVicidialDate(today);
    const dayStart = vicidialDayRange(today).start;
    // Every query at once (7 queries, one round trip of waiting), not one after another.
    const [lastRuns, lastSuccesses, statusNames, counts, oursToday, oursYesterday, runStarts] = await Promise.all([
      store.latestRuns(SYNC_JOB_NAMES),
      store.latestRuns(SYNC_JOB_NAMES, "success"),
      store.statusNames(),
      store.dispoCounts(yesterday, today),
      store.callStatusCounts(dayStart, vicidialDayRange(today).end),
      store.callStatusCounts(vicidialDayRange(yesterday).start, dayStart),
      store.runStarts("live-floor", "success", dayStart),
    ]);

    const jobs = SYNC_JOB_NAMES.map((job) => {
      const lastRun = lastRuns.get(job) ?? null;
      const lastSuccess = lastSuccesses.get(job) ?? null;
      const lastSuccessAt = lastSuccess ? (lastSuccess.finishedAt ?? lastSuccess.startedAt) : null;
      const intervalMs = syncJobIntervalsMs[job];
      return {
        job,
        intervalMs,
        lastRun: lastRun ? presentRun(lastRun) : null,
        lastSuccessAt: isoOrNull(lastSuccessAt),
        late: isLate(lastSuccessAt, intervalMs, at),
      };
    });
    const dispoCheck = [
      dispoCheckDay(today, vicidialCounts(counts, today), oursToday, statusNames),
      dispoCheckDay(yesterday, vicidialCounts(counts, yesterday), oursYesterday, statusNames),
    ];
    const gaps = snapshotGaps(runStarts, dayStart, at);
    const liveFloor = jobs.find((j) => j.job === "live-floor");
    const reasons = bannerReasons({
      lateJobs: jobs.filter((j) => j.late).map((j) => j.job),
      lastLiveFloorFailed: liveFloor?.lastRun?.status === "failed",
      dispoCheck,
    });

    const body: SyncHealthResponse = {
      asOf: iso(at),
      jobs,
      dispoCheck,
      snapshotGaps: gaps,
      banner: reasons.length > 0,
      bannerReasons: reasons,
    };
    res.json(body);
  });

  r.get("/sync/runs", "sync.view", async (req, res, { access }) => {
    const q = parseInput(runsQuery, req.query, "query");
    if (wantsCsv(req, access)) {
      const { items } = await store.syncRuns({ job: q.job, status: q.status }, { skip: 0, take: MAX_CSV_ROWS + 1 });
      await sendCsv(
        res,
        {
          name: "sync-runs",
          header: ["job", ...timeHeader("started"), ...timeHeader("finished"), "status", "rows written", "error", "notes"],
          rows: items.map((run) => [
            run.job,
            ...timeCells(run.startedAt),
            ...timeCells(run.finishedAt),
            run.status,
            run.rowsWritten,
            run.error,
            run.notes,
          ]),
        },
        csvFileName("sync-runs"),
      );
      return;
    }
    const { items, total } = await store.syncRuns({ job: q.job, status: q.status }, pageWindow(q));
    const body: SyncRunsResponse = { items: items.map(presentRun), page: q.page, pageSize: q.pageSize, total };
    res.json(body);
  });
}
