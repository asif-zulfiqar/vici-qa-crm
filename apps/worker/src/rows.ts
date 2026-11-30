// Pure functions that turn parsed VICIdial data into database rows.
// No database, no network: easy to test with the fixtures.
import {
  fromVicidialTime,
  isZeroVicidialTime,
  type AgentStats,
  type Campaign,
  type DispoReportRow,
  type Lead,
  type LeadCallback,
  type LoggedInAgent,
  type PhoneLogRow,
  type Recording,
} from "@vici/shared";

export type AgentRow = {
  vicidialUser: string;
  fullName: string | null;
  userGroup: string | null;
};

export type SnapshotRow = {
  vicidialUser: string;
  takenAt: Date;
  campaignId: string | null;
  status: string;
  pauseCode: string | null;
  subStatus: string | null;
  leadId: string | null;
  callId: string | null;
  callsToday: number | null;
};

export type DailyStatRow = {
  vicidialUser: string;
  statDate: Date;
  calls: number;
  talkSec: number;
  pauseSec: number;
  waitSec: number;
  dispoSec: number;
  deadSec: number;
  loggedInSec: number;
  sessions: number;
  pauses: number;
  raw: Record<string, unknown>;
};

/** The recording fields of a call. Status and outcome fields are filled in separately. */
export type CallRow = {
  recordingId: string;
  vicidialUser: string;
  leadId: string | null;
  phone: string | null;
  startedAt: Date;
  durationSec: number | null;
  recordingUrl: string;
};

/** A call that has no status yet. */
export type PendingCall = {
  recordingId: string;
  vicidialUser: string;
  phone: string | null;
  startedAt: Date;
  outcomeAttempts: number;
};

/** A call without a status, as `outcomes:check` reads it (read only). */
export type UnmatchedCall = {
  recordingId: string;
  vicidialUser: string;
  phone: string;
  startedAt: Date;
  /** Recording length. */
  durationSec: number | null;
  outcomeAttempts: number;
};

export type CallOutcome = {
  status: string;
  listId: string | null;
  /** null when VICIdial left length_in_sec empty. */
  callLengthSec: number | null;
  hangupReason: string | null;
};

export type LeadStatusHitRow = {
  status: string;
  callDate: Date;
  leadId: string;
  vicidialUser: string | null;
  currentStatus: string | null;
  phone: string | null;
  listId: string | null;
  lastCallAt: Date | null;
  raw: Record<string, unknown>;
};

export type CallbackRow = {
  leadId: string;
  callbackAt: Date;
  vicidialUser: string | null;
  status: string | null;
  comments: string | null;
  raw: Record<string, unknown>;
};

export type CampaignRow = {
  campaignId: string;
  name: string | null;
  active: boolean;
  dialMethod: string | null;
  raw: Record<string, unknown>;
};

/** "2026-11-25" -> the Date Prisma expects for a `date` column (midnight UTC of that day). */
export function dayToDbDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

export function roundDownToSecond(date: Date): Date {
  return new Date(Math.floor(date.getTime() / 1000) * 1000);
}

/** Keeps the last item for each key. */
function uniqueBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  return [...new Map(items.map((item) => [key(item), item])).values()];
}

export function toAgentRows(
  agents: readonly {
    user: string;
    fullName: string | null;
    userGroup: string | null;
  }[],
): AgentRow[] {
  return uniqueBy(agents, (a) => a.user).map((a) => ({
    vicidialUser: a.user,
    fullName: a.fullName,
    userGroup: a.userGroup,
  }));
}

/** One snapshot per agent; every row of one run gets the same `takenAt` (rounded to the second). */
export function toSnapshotRows(
  agents: readonly LoggedInAgent[],
  runAt: Date,
): SnapshotRow[] {
  const takenAt = roundDownToSecond(runAt);
  return uniqueBy(agents, (a) => a.user).map((a) => ({
    vicidialUser: a.user,
    takenAt,
    campaignId: a.campaignId,
    status: a.status,
    pauseCode: a.pauseCode,
    subStatus: a.subStatus,
    leadId: a.leadId,
    callId: a.callId,
    callsToday: a.callsToday,
  }));
}

export function toDailyStatRows(
  stats: readonly AgentStats[],
  day: string,
): DailyStatRow[] {
  const statDate = dayToDbDate(day);
  return uniqueBy(stats, (s) => s.user).map((s) => ({
    vicidialUser: s.user,
    statDate,
    calls: s.calls,
    talkSec: s.talkSec,
    pauseSec: s.pauseSec,
    waitSec: s.waitSec,
    dispoSec: s.dispoSec,
    deadSec: s.deadSec,
    loggedInSec: s.loggedInSec,
    sessions: s.sessions,
    pauses: s.pauses,
    raw: s.raw,
  }));
}

/** Recordings without a URL are left out (the column is required); the caller counts them. */
export function toCallRows(recordings: readonly Recording[]): CallRow[] {
  return uniqueBy(recordings, (r) => r.recordingId).flatMap((r) =>
    r.url
      ? [
          {
            recordingId: r.recordingId,
            vicidialUser: r.user,
            leadId: r.leadId,
            phone: r.phone,
            startedAt: r.startedAt,
            durationSec: r.durationSec,
            recordingUrl: r.url,
          },
        ]
      : [],
  );
}

/** True when a stored call differs from the fresh recording data (so it needs an update). */
export function callRowChanged(stored: CallRow, fresh: CallRow): boolean {
  return (
    stored.vicidialUser !== fresh.vicidialUser ||
    stored.leadId !== fresh.leadId ||
    stored.phone !== fresh.phone ||
    stored.startedAt.getTime() !== fresh.startedAt.getTime() ||
    stored.durationSec !== fresh.durationSec ||
    stored.recordingUrl !== fresh.recordingUrl
  );
}

/**
 * Calls whose outcome we should look up now: a phone is known, the call started at least
 * `minAgeMs` ago (VICIdial writes the log row when the call ends), and fewer than
 * `maxAttempts` lookups have failed. Oldest first.
 */
export function pickCallsNeedingOutcome(
  calls: readonly PendingCall[],
  now: Date,
  rules: { minAgeMs: number; maxAttempts: number },
): PendingCall[] {
  const latestStart = now.getTime() - rules.minAgeMs;
  return calls
    .filter(
      (c) =>
        c.phone !== null &&
        c.outcomeAttempts < rules.maxAttempts &&
        c.startedAt.getTime() <= latestStart,
    )
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
}

/** Statuses that mean "the call is still going", not a final disposition. */
const LIVE_STATUSES = new Set(["INCALL", "QUEUE"]);

export function isFinalStatus(status: string | null): status is string {
  return (
    status !== null &&
    status.trim() !== "" &&
    !LIVE_STATUSES.has(status.trim().toUpperCase())
  );
}

export function toLeadStatusHitRows(
  leads: readonly Lead[],
  status: string,
  day: string,
): LeadStatusHitRow[] {
  const callDate = dayToDbDate(day);
  return uniqueBy(leads, (l) => l.leadId).map((l) => ({
    status,
    callDate,
    leadId: l.leadId,
    vicidialUser: l.user,
    currentStatus: l.status,
    phone: l.phoneNumber || null,
    listId: l.listId || null,
    lastCallAt: l.lastCallAt,
    raw: l.raw,
  }));
}

/** Callbacks without a callback time are left out (it is part of the key); the caller counts them. */
export function toCallbackRows(
  callbacks: readonly LeadCallback[],
): CallbackRow[] {
  const rows = callbacks.flatMap((c) =>
    c.callbackAt
      ? [
          {
            leadId: c.leadId,
            callbackAt: c.callbackAt,
            vicidialUser: c.user,
            status: c.status,
            comments: c.comments,
            raw: c.raw,
          },
        ]
      : [],
  );
  return uniqueBy(rows, (r) => `${r.leadId}|${r.callbackAt.toISOString()}`);
}

export function toCampaignRows(campaigns: readonly Campaign[]): CampaignRow[] {
  return uniqueBy(campaigns, (c) => c.campaignId).map((c) => ({
    campaignId: c.campaignId,
    name: c.name,
    active: c.active,
    dialMethod: c.dialMethod,
    raw: c.raw,
  }));
}

// ---------------------------------------------------------------------------
// Final scope data (Task 03c Step B)
// ---------------------------------------------------------------------------

/** One phone_number_log row, as stored in lead_calls (natural key: phone, call date, user). */
export type LeadCallRow = {
  phone: string;
  callDate: Date;
  vicidialUser: string;
  callStatus: string | null;
  lengthSec: number | null;
  hangupReason: string | null;
  listId: string | null;
  leadStatus: string | null;
  raw: Record<string, unknown>;
};

export function toLeadCallRows(rows: readonly PhoneLogRow[]): LeadCallRow[] {
  return uniqueBy(rows, (r) => `${r.phoneNumber} ${r.callDate.toISOString()} ${r.user}`).map((r) => ({
    phone: r.phoneNumber,
    callDate: r.callDate,
    vicidialUser: r.user,
    callStatus: r.callStatus,
    lengthSec: r.lengthSec,
    hangupReason: r.hangupReason,
    listId: r.listId,
    leadStatus: r.leadStatus,
    raw: r.raw,
  }));
}

/** One lead_all_info answer, as stored in leads. */
export type LeadRow = {
  leadId: string;
  listId: string | null;
  status: string | null;
  phone: string | null;
  vendorLeadCode: string | null;
  sourceId: string | null;
  firstName: string | null;
  lastName: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  email: string | null;
  calledCount: number | null;
  lastLocalCallTime: Date | null;
  entryDate: Date | null;
  raw: Record<string, unknown>;
};

/** entry_date is not in our build's lead_all_info; read it from raw when a build sends it. */
function entryDateOf(raw: Record<string, unknown>): Date | null {
  const value = raw.entry_date;
  if (typeof value !== "string" || value.trim() === "" || isZeroVicidialTime(value)) return null;
  try {
    return fromVicidialTime(value.trim());
  } catch {
    return null;
  }
}

export function toLeadRow(lead: Lead): LeadRow {
  return {
    leadId: lead.leadId,
    listId: lead.listId.trim() === "" ? null : lead.listId,
    status: lead.status,
    phone: lead.phoneNumber.trim() === "" ? null : lead.phoneNumber,
    vendorLeadCode: lead.vendorLeadCode,
    sourceId: lead.sourceId,
    firstName: lead.firstName,
    lastName: lead.lastName,
    address1: lead.address1,
    address2: lead.address2,
    city: lead.city,
    state: lead.state,
    postalCode: lead.postalCode,
    email: lead.email,
    calledCount: lead.calledCount,
    lastLocalCallTime: lead.lastCallAt,
    entryDate: entryDateOf(lead.raw),
    raw: lead.raw,
  };
}

/** The cumulative day totals of one agent in one Eastern hour (agent_hour_stats). */
export type HourStatRow = {
  vicidialUser: string;
  statDate: Date;
  hour: number;
  calls: number;
  talkSec: number;
  pauseSec: number;
  waitSec: number;
  dispoSec: number;
  deadSec: number;
  loggedInSec: number;
  takenAt: Date;
};

export function toHourStatRows(stats: readonly AgentStats[], day: string, hour: number, takenAt: Date): HourStatRow[] {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error(`hour must be 0-23, got ${hour}`);
  return toDailyStatRows(stats, day).map((row) => ({
    vicidialUser: row.vicidialUser,
    statDate: row.statDate,
    hour,
    calls: row.calls,
    talkSec: row.talkSec,
    pauseSec: row.pauseSec,
    waitSec: row.waitSec,
    dispoSec: row.dispoSec,
    deadSec: row.deadSec,
    loggedInSec: row.loggedInSec,
    takenAt,
  }));
}

/** A live-floor reading with a campaign, for campaignNearCall. */
export type CampaignReading = { vicidialUser: string; takenAt: Date; campaignId: string };

export const CAMPAIGN_MAX_GAP_MS = 2 * 60_000;

/**
 * The campaign of the agent's live-floor reading closest to the call start, at most 2 minutes
 * away (before or after; on a tie, the earlier reading). null when there is none.
 */
export function campaignNearCall(
  call: { vicidialUser: string; startedAt: Date },
  readings: readonly CampaignReading[],
  maxGapMs: number = CAMPAIGN_MAX_GAP_MS,
): string | null {
  let best: { reading: CampaignReading; gap: number } | null = null;
  for (const reading of readings) {
    if (reading.vicidialUser !== call.vicidialUser) continue;
    const gap = Math.abs(reading.takenAt.getTime() - call.startedAt.getTime());
    if (gap > maxGapMs) continue;
    if (!best || gap < best.gap || (gap === best.gap && reading.takenAt < best.reading.takenAt)) best = { reading, gap };
  }
  return best?.reading.campaignId ?? null;
}

/** lead_status_search answers at most this many rows; a full answer may be cut off. */
export const LEAD_STATUS_SEARCH_LIMIT = 2000;

/** One status of one campaign on one Eastern day (dispo_report_counts). */
export type DispoCountRow = { statDate: Date; campaignId: string; status: string; count: number };

/** Statuses with a count of 0 are left out (VICIdial lists a status for every campaign once it occurs in one). */
export function toDispoCountRows(report: readonly DispoReportRow[], day: string): DispoCountRow[] {
  const statDate = dayToDbDate(day);
  return report.flatMap((row) =>
    row.statuses
      .filter((s) => s.count > 0)
      .map((s) => ({ statDate, campaignId: row.campaignId, status: s.status, count: s.count })),
  );
}

/** call_dispo_report joins campaign ids with "-": an id that is not letters, digits or _ cannot be sent. */
export const DISPO_REPORT_CAMPAIGN = /^[A-Za-z0-9_]{1,20}$/;
