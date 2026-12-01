// Every schedule and limit of the worker in one place, so they are easy to find and change.
// VICIdial has no rate limit or caching: never poll anything faster than every 30 seconds.
import { syncJobIntervalsMs } from "@vici/shared";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

export const config = {
  /** How often each sync job runs. Kept in @vici/shared: the api's sync health page needs them too. */
  intervalsMs: syncJobIntervalsMs,

  nightly: {
    /** Re-sync yesterday once a day, any time after this hour (US Eastern). */
    afterHourEastern: 2,
    /** How often the worker checks whether the nightly run is due. */
    checkEveryMs: MINUTE,
  },

  /** Looking up how a recorded call ended (phone_number_log). */
  outcomes: {
    /** Wait this long after a call starts: VICIdial writes the log row when the call ends. */
    minAgeMs: 2 * MINUTE,
    /** Give up on a call after this many lookups without a match. */
    maxAttempts: 5,
    /**
     * The log row of a call is the same agent's row for the same phone whose call_date is at
     * most this many seconds before / after the recording start (closest wins).
     * Checked on 29 Nov with `npm run outcomes:check`: unmatched calls were still INCALL, so 0 / 60 stays.
     * Measure again with that command before changing them.
     */
    matchBeforeSec: 0,
    matchAfterSec: 60,
  },

  /** Reading leads (lead_all_info) in the calls job. */
  leads: {
    /** At most this many lead_all_info requests per run (one per second); the rest waits for the next run. */
    maxPerRun: 150,
    /** A lead VICIdial answered "not found" for is not asked again for this long. */
    notFoundTtlMs: 24 * 60 * MINUTE,
  },

  retention: {
    snapshotDays: 90,
    /** live-floor alone writes about 2,880 sync_runs rows a day. */
    syncRunDays: 30,
  },

  /** On SIGINT/SIGTERM, wait at most this long for running jobs to finish. */
  shutdownTimeoutMs: 30 * SECOND,

  /** Longest error text stored in sync_runs.error. */
  maxErrorLength: 1000,
} as const;
