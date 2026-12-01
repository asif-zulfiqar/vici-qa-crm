// calls: recordings of one Eastern day, their outcomes, the phones' call history and the leads.
//
// 1. Recordings: recording_lookup needs agent + day, so we ask per agent. Agents = those in the
//    day's agent_daily_stats plus those seen on the live floor that day (never a fixed list).
// 2. Outcomes: recording_lookup does not say how a call ended. phone_number_log does, so for each
//    call without a status we read the log of its phone (once per phone per run) and use
//    matchCallLog to find its row. Every row of that log is also kept in lead_calls (the
//    lead history).
// 3. Leads: lead_all_info for each lead of the day that is not in `leads` yet, and again for
//    the lead of every NEW call (at most once per run, at most config.leads.maxPerRun).
// 4. Campaign and list of the day's calls, where still empty: the campaign from the agent's
//    live-floor reading closest to the call start (2 minutes at most), the list from the lead.
//    (A matched log row already gave the list in step 2.) No VICIdial request.
//
// Requests go one at a time (await in a loop, no Promise.all), so the live floor's request
// gets its turn in the client queue between ours. When the dialer cannot be reached, the
// later VICIdial steps are skipped for this run.
import { matchCallLog, vicidialDayRange, type PhoneLogRow } from "@vici/shared";
import { config } from "../config";
import {
  CAMPAIGN_MAX_GAP_MS,
  campaignNearCall,
  isFinalStatus,
  pickCallsNeedingOutcome,
  toCallRows,
  toLeadCallRows,
  toLeadRow,
  type LeadCallRow,
} from "../rows";
import type { OutcomeUpdate } from "../store";
import { describeError, dialerUnreachable, type DayJob, type JobContext } from "./context";

/** Outcome writes are sent in one batch per this many phones looked up. */
export const FLUSH_EVERY = 50;

export const syncCalls: DayJob = async (ctx, day) => {
  const problems: string[] = [];
  const notes: string[] = [];
  let rows = 0;
  /** Leads of the day's calls, and the leads of calls that are new in this run (first). */
  const dayLeadIds = new Set<string>();
  const newLeadIds = new Set<string>();

  for (const user of await ctx.store.agentsActiveOn(day)) {
    try {
      const recordings = await ctx.vici.recordingLookup(user, day);
      const callRows = toCallRows(recordings);
      const withoutUrl = recordings.length - callRows.length;
      // Not an error: the URL usually appears a little later (call or upload not finished).
      // The next run picks the recording up.
      if (withoutUrl > 0)
        notes.push(
          `recording_lookup ${user}: ${withoutUrl} recording(s) without a URL`,
        );
      const fresh = new Set(await ctx.store.newRecordingIds(callRows.map((c) => c.recordingId)));
      for (const call of callRows) {
        if (call.leadId === null) continue;
        dayLeadIds.add(call.leadId);
        if (fresh.has(call.recordingId)) newLeadIds.add(call.leadId);
      }
      rows += await ctx.store.saveCalls(callRows);
    } catch (error) {
      // One agent failing does not stop the others.
      problems.push(`recording_lookup ${user}: ${describeError(error)}`);
    }
  }

  const outcomes = await fillOutcomes(ctx, problems);
  rows += outcomes.rows;
  if (!outcomes.dialerDown) rows += await syncLeads(ctx, [...newLeadIds], [...dayLeadIds], problems, notes);
  rows += await fillCampaigns(ctx, day);
  rows += await ctx.store.fillListIdsFromLeads(day);
  return { rows, problems, notes };
};

/**
 * Looks up outcomes of calls without a status and keeps every log row read in lead_calls.
 * Returns rows written, and whether the dialer could not be reached; adds to `problems`.
 */
export async function fillOutcomes(
  ctx: JobContext,
  problems: string[],
): Promise<{ rows: number; dialerDown: boolean }> {
  const now = ctx.now();
  const rules = config.outcomes;
  const candidates = await ctx.store.findCallsWithoutStatus({
    maxAttempts: rules.maxAttempts,
    startedBefore: new Date(now.getTime() - rules.minAgeMs),
  });
  const pending = pickCallsNeedingOutcome(candidates, now, rules);

  // phone -> its log rows, or "failed" when the lookup failed in this run.
  const logs = new Map<string, PhoneLogRow[] | "failed">();
  const newStatuses = new Set<string>();
  let rows = 0;
  let dialerDown = false;

  // Written in batches: one statement per kind for every FLUSH_EVERY phones, not one per call
  // (each statement is a round trip to the database).
  let outcomes: OutcomeUpdate[] = [];
  let missing: string[] = [];
  let leadCalls: LeadCallRow[] = [];
  const flush = async () => {
    if (leadCalls.length > 0) rows += await ctx.store.upsertLeadCalls(leadCalls);
    if (outcomes.length > 0) {
      const statusOf = new Map(outcomes.map((o) => [o.recordingId, o.outcome.status]));
      for (const recordingId of await ctx.store.saveCallOutcomes(outcomes)) {
        rows++;
        newStatuses.add(statusOf.get(recordingId)!);
      }
    }
    if (missing.length > 0) rows += await ctx.store.markOutcomesMissing(missing, now);
    outcomes = [];
    missing = [];
    leadCalls = [];
  };

  for (const call of pending) {
    const phone = call.phone!; // pickCallsNeedingOutcome only returns calls with a phone

    let log = logs.get(phone);
    if (log === undefined) {
      if (logs.size > 0 && logs.size % FLUSH_EVERY === 0) await flush();
      try {
        log = await ctx.vici.phoneNumberLog(phone);
        // The phone's call history (lead_calls), whatever the match below finds.
        leadCalls.push(...toLeadCallRows(log));
      } catch (error) {
        if (dialerUnreachable(error)) {
          // The dialer is down: stop here and do not use up the calls' tries.
          problems.push(
            `phone_number_log: ${describeError(error)}; outcomes stopped for this run`,
          );
          dialerDown = true;
          break;
        }
        problems.push(
          `phone_number_log for recording ${call.recordingId}: ${describeError(error)}`,
        );
        log = "failed";
      }
      logs.set(phone, log);
    }

    const match =
      log === "failed"
        ? null
        : matchCallLog(
            { user: call.vicidialUser, startedAt: call.startedAt, phone },
            log,
            { beforeSec: rules.matchBeforeSec, afterSec: rules.matchAfterSec },
          );
    if (match && isFinalStatus(match.callStatus)) {
      outcomes.push({
        recordingId: call.recordingId,
        outcome: {
          status: match.callStatus,
          listId: match.listId,
          callLengthSec: match.lengthSec,
          hangupReason: match.hangupReason,
        },
        checkedAt: now,
      });
    } else {
      // No row yet, the call is still live, or the lookup failed: count one try.
      missing.push(call.recordingId);
    }
  }
  // Also after a stop: what was found before it is kept.
  await flush();

  rows += await ctx.store.addStatusCodes([...newStatuses]);
  ctx.log.debug(
    { pending: pending.length, phones: logs.size },
    "outcomes checked",
  );
  return { rows, dialerDown };
}

/**
 * lead_all_info for the leads of new calls (first) and for the day's leads not stored yet, at
 * most ctx.leadsPerRun (default config.leads.maxPerRun; none in sync:once); the rest is a note
 * for the next run. A lead VICIdial does not know is a note too (it may have been deleted), and
 * the running worker does not ask for it again for 24 hours. Lead fields are personal data: they
 * never go into problems, notes or logs, only the lead id does.
 */
async function syncLeads(
  ctx: JobContext,
  newLeadIds: string[],
  dayLeadIds: string[],
  problems: string[],
  notes: string[],
): Promise<number> {
  const now = ctx.now();
  const missing = await ctx.store.missingLeadIds(dayLeadIds);
  const all = [...new Set([...newLeadIds, ...missing])];
  const remembered = all.filter((id) => ctx.leadsNotFound?.has(id, now));
  const wanted = all.filter((id) => !ctx.leadsNotFound?.has(id, now));
  if (remembered.length > 0)
    notes.push(`lead_all_info: ${remembered.length} lead(s) VICIdial did not know in the last 24 h, not asked again`);
  const max = ctx.leadsPerRun === undefined ? config.leads.maxPerRun : ctx.leadsPerRun;
  const todo = max === null ? wanted : wanted.slice(0, max);
  if (todo.length < wanted.length) notes.push(`lead_all_info: ${wanted.length - todo.length} lead(s) left for the next run`);

  let rows = 0;
  for (const leadId of todo) {
    try {
      const lead = (await ctx.vici.leadAllInfo(leadId)).find((l) => l.leadId === leadId);
      if (!lead) {
        notes.push(`lead_all_info lead ${leadId}: not found`);
        ctx.leadsNotFound?.add(leadId, now);
        continue;
      }
      rows += await ctx.store.upsertLeads([toLeadRow(lead)]);
    } catch (error) {
      if (dialerUnreachable(error)) {
        problems.push(`lead_all_info: ${describeError(error)}; leads stopped for this run`);
        break;
      }
      problems.push(`lead_all_info lead ${leadId}: ${describeError(error)}`);
    }
  }
  return rows;
}

/** Fills the campaign of the day's calls that have none, from live-floor readings. */
async function fillCampaigns(ctx: JobContext, day: string): Promise<number> {
  const calls = await ctx.store.callsWithoutCampaign(day);
  if (calls.length === 0) return 0;
  const { start, end } = vicidialDayRange(day);
  const readings = await ctx.store.campaignReadings(
    [...new Set(calls.map((c) => c.vicidialUser))],
    new Date(start.getTime() - CAMPAIGN_MAX_GAP_MS),
    new Date(end.getTime() + CAMPAIGN_MAX_GAP_MS),
  );
  const updates = calls.flatMap((call) => {
    const campaignId = campaignNearCall(call, readings);
    return campaignId === null ? [] : [{ recordingId: call.recordingId, campaignId }];
  });
  return ctx.store.setCallCampaigns(updates);
}
