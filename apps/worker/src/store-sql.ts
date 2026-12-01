// The bulk statements of the store, per table (pure; see bulk-sql.ts for the rules).
// Column names are the real Postgres names from the migrations in packages/db/prisma.
import { Prisma } from "@vici/db";
import { param, updateStatements, upsertStatements, type UpdateSpec, type UpsertSpec } from "./bulk-sql";
import type {
  AgentRow,
  CallbackRow,
  CallOutcome,
  CallRow,
  CampaignRow,
  DailyStatRow,
  DispoCountRow,
  HourStatRow,
  LeadCallRow,
  LeadRow,
  LeadStatusHitRow,
} from "./rows";

const iso = (date: Date) => date.toISOString();
const day = (date: Date) => date.toISOString().slice(0, 10);

/** Agents. Live floor (`seenAt`) also sets last_seen_at; agent-stats leaves it alone. */
export function agentStatements(rows: readonly AgentRow[], seenAt: Date | null): Prisma.Sql[] {
  const spec: UpsertSpec<AgentRow> = {
    table: "agents",
    columns: [
      { name: "vicidial_user", type: "text", value: (r) => r.vicidialUser },
      { name: "full_name", type: "text", value: (r) => r.fullName },
      { name: "user_group", type: "text", value: (r) => r.userGroup },
      ...(seenAt ? [{ name: "last_seen_at", type: "timestamptz" as const, value: () => seenAt }] : []),
    ],
    conflict: ["vicidial_user"],
    update: ["full_name", "user_group", ...(seenAt ? ["last_seen_at"] : [])],
    key: (r) => r.vicidialUser,
  };
  return upsertStatements(spec, rows);
}

const dailyStatSpec: UpsertSpec<DailyStatRow> = {
  table: "agent_daily_stats",
  columns: [
    { name: "vicidial_user", type: "text", value: (r) => r.vicidialUser },
    { name: "stat_date", type: "date", value: (r) => r.statDate },
    { name: "calls", type: "int", value: (r) => r.calls },
    { name: "talk_sec", type: "int", value: (r) => r.talkSec },
    { name: "pause_sec", type: "int", value: (r) => r.pauseSec },
    { name: "wait_sec", type: "int", value: (r) => r.waitSec },
    { name: "dispo_sec", type: "int", value: (r) => r.dispoSec },
    { name: "dead_sec", type: "int", value: (r) => r.deadSec },
    { name: "logged_in_sec", type: "int", value: (r) => r.loggedInSec },
    { name: "sessions", type: "int", value: (r) => r.sessions },
    { name: "pauses", type: "int", value: (r) => r.pauses },
    { name: "raw", type: "jsonb", value: (r) => r.raw },
  ],
  conflict: ["vicidial_user", "stat_date"],
  update: ["calls", "talk_sec", "pause_sec", "wait_sec", "dispo_sec", "dead_sec", "logged_in_sec", "sessions", "pauses", "raw"],
  touch: "synced_at",
  key: (r) => `${r.vicidialUser}|${day(r.statDate)}`,
};

const hourStatSpec: UpsertSpec<HourStatRow> = {
  table: "agent_hour_stats",
  columns: [
    { name: "vicidial_user", type: "text", value: (r) => r.vicidialUser },
    { name: "stat_date", type: "date", value: (r) => r.statDate },
    { name: "hour", type: "int", value: (r) => r.hour },
    { name: "calls", type: "int", value: (r) => r.calls },
    { name: "talk_sec", type: "int", value: (r) => r.talkSec },
    { name: "pause_sec", type: "int", value: (r) => r.pauseSec },
    { name: "wait_sec", type: "int", value: (r) => r.waitSec },
    { name: "dispo_sec", type: "int", value: (r) => r.dispoSec },
    { name: "dead_sec", type: "int", value: (r) => r.deadSec },
    { name: "logged_in_sec", type: "int", value: (r) => r.loggedInSec },
    { name: "taken_at", type: "timestamptz", value: (r) => r.takenAt },
  ],
  conflict: ["vicidial_user", "stat_date", "hour"],
  update: ["calls", "talk_sec", "pause_sec", "wait_sec", "dispo_sec", "dead_sec", "logged_in_sec", "taken_at"],
  touch: "synced_at",
  key: (r) => `${r.vicidialUser}|${day(r.statDate)}|${String(r.hour).padStart(2, "0")}`,
};

const leadStatusHitSpec: UpsertSpec<LeadStatusHitRow> = {
  table: "lead_status_hits",
  columns: [
    { name: "status", type: "text", value: (r) => r.status },
    { name: "call_date", type: "date", value: (r) => r.callDate },
    { name: "lead_id", type: "text", value: (r) => r.leadId },
    { name: "vicidial_user", type: "text", value: (r) => r.vicidialUser },
    { name: "current_status", type: "text", value: (r) => r.currentStatus },
    { name: "phone", type: "text", value: (r) => r.phone },
    { name: "list_id", type: "text", value: (r) => r.listId },
    { name: "last_call_at", type: "timestamptz", value: (r) => r.lastCallAt },
    { name: "raw", type: "jsonb", value: (r) => r.raw },
  ],
  conflict: ["status", "call_date", "lead_id"],
  update: ["vicidial_user", "current_status", "phone", "list_id", "last_call_at", "raw"],
  touch: "synced_at",
  key: (r) => `${r.status}|${day(r.callDate)}|${r.leadId}`,
};

const callbackSpec: UpsertSpec<CallbackRow> = {
  table: "callbacks",
  columns: [
    { name: "lead_id", type: "text", value: (r) => r.leadId },
    { name: "callback_at", type: "timestamptz", value: (r) => r.callbackAt },
    { name: "vicidial_user", type: "text", value: (r) => r.vicidialUser },
    { name: "status", type: "text", value: (r) => r.status },
    { name: "comments", type: "text", value: (r) => r.comments },
    { name: "raw", type: "jsonb", value: (r) => r.raw },
  ],
  conflict: ["lead_id", "callback_at"],
  update: ["vicidial_user", "status", "comments", "raw"],
  touch: "synced_at",
  key: (r) => `${r.leadId}|${iso(r.callbackAt)}`,
};

const campaignSpec: UpsertSpec<CampaignRow> = {
  table: "campaigns",
  columns: [
    { name: "campaign_id", type: "text", value: (r) => r.campaignId },
    { name: "name", type: "text", value: (r) => r.name },
    { name: "active", type: "bool", value: (r) => r.active },
    { name: "dial_method", type: "text", value: (r) => r.dialMethod },
    { name: "raw", type: "jsonb", value: (r) => r.raw },
  ],
  conflict: ["campaign_id"],
  update: ["name", "active", "dial_method", "raw"],
  touch: "synced_at",
  key: (r) => r.campaignId,
};

const leadCallSpec: UpsertSpec<LeadCallRow> = {
  table: "lead_calls",
  columns: [
    { name: "phone", type: "text", value: (r) => r.phone },
    { name: "call_date", type: "timestamptz", value: (r) => r.callDate },
    { name: "vicidial_user", type: "text", value: (r) => r.vicidialUser },
    { name: "call_status", type: "text", value: (r) => r.callStatus },
    { name: "length_sec", type: "int", value: (r) => r.lengthSec },
    { name: "hangup_reason", type: "text", value: (r) => r.hangupReason },
    { name: "list_id", type: "text", value: (r) => r.listId },
    { name: "lead_status", type: "text", value: (r) => r.leadStatus },
    { name: "raw", type: "jsonb", value: (r) => r.raw },
  ],
  conflict: ["phone", "call_date", "vicidial_user"],
  update: ["call_status", "length_sec", "hangup_reason", "list_id", "lead_status", "raw"],
  touch: "synced_at",
  key: (r) => `${r.phone}|${iso(r.callDate)}|${r.vicidialUser}`,
};

const leadSpec: UpsertSpec<LeadRow> = {
  table: "leads",
  columns: [
    { name: "lead_id", type: "text", value: (r) => r.leadId },
    { name: "list_id", type: "text", value: (r) => r.listId },
    { name: "status", type: "text", value: (r) => r.status },
    { name: "phone", type: "text", value: (r) => r.phone },
    { name: "vendor_lead_code", type: "text", value: (r) => r.vendorLeadCode },
    { name: "source_id", type: "text", value: (r) => r.sourceId },
    { name: "first_name", type: "text", value: (r) => r.firstName },
    { name: "last_name", type: "text", value: (r) => r.lastName },
    { name: "address1", type: "text", value: (r) => r.address1 },
    { name: "address2", type: "text", value: (r) => r.address2 },
    { name: "city", type: "text", value: (r) => r.city },
    { name: "state", type: "text", value: (r) => r.state },
    { name: "postal_code", type: "text", value: (r) => r.postalCode },
    { name: "email", type: "text", value: (r) => r.email },
    { name: "called_count", type: "int", value: (r) => r.calledCount },
    { name: "last_local_call_time", type: "timestamptz", value: (r) => r.lastLocalCallTime },
    { name: "entry_date", type: "timestamptz", value: (r) => r.entryDate },
    { name: "raw", type: "jsonb", value: (r) => r.raw },
  ],
  conflict: ["lead_id"],
  update: [
    "list_id",
    "status",
    "phone",
    "vendor_lead_code",
    "source_id",
    "first_name",
    "last_name",
    "address1",
    "address2",
    "city",
    "state",
    "postal_code",
    "email",
    "called_count",
    "last_local_call_time",
    "entry_date",
    "raw",
  ],
  touch: "synced_at",
  key: (r) => r.leadId,
};

const dispoCountSpec: UpsertSpec<DispoCountRow> = {
  table: "dispo_report_counts",
  columns: [
    { name: "stat_date", type: "date", value: (r) => r.statDate },
    { name: "campaign_id", type: "text", value: (r) => r.campaignId },
    { name: "status", type: "text", value: (r) => r.status },
    { name: "count", type: "int", value: (r) => r.count },
  ],
  conflict: ["stat_date", "campaign_id", "status"],
  update: ["count"],
  touch: "synced_at",
  key: (r) => `${day(r.statDate)}|${r.campaignId}|${r.status}`,
};

export const dailyStatStatements = (rows: readonly DailyStatRow[]) => upsertStatements(dailyStatSpec, rows);
export const hourStatStatements = (rows: readonly HourStatRow[]) => upsertStatements(hourStatSpec, rows);
export const leadStatusHitStatements = (rows: readonly LeadStatusHitRow[]) => upsertStatements(leadStatusHitSpec, rows);
export const callbackStatements = (rows: readonly CallbackRow[]) => upsertStatements(callbackSpec, rows);
export const campaignStatements = (rows: readonly CampaignRow[]) => upsertStatements(campaignSpec, rows);
export const leadCallStatements = (rows: readonly LeadCallRow[]) => upsertStatements(leadCallSpec, rows);
export const leadStatements = (rows: readonly LeadRow[]) => upsertStatements(leadSpec, rows);
export const dispoCountStatements = (rows: readonly DispoCountRow[]) => upsertStatements(dispoCountSpec, rows);

/**
 * Removes the day's counts that are not in `rows` (a status that dropped out of the report).
 * Run after dispoCountStatements. No rows -> every count of the day goes.
 */
export function dispoStaleDeleteStatement(statDate: Date, rows: readonly DispoCountRow[]): Prisma.Sql {
  const dayParam = param(statDate, "date");
  if (rows.length === 0) return Prisma.sql`DELETE FROM "dispo_report_counts" WHERE "stat_date" = ${dayParam}`;
  const keep = Prisma.join(rows.map((r) => Prisma.sql`(${param(r.campaignId, "text")}, ${param(r.status, "text")})`));
  return Prisma.sql`DELETE FROM "dispo_report_counts" WHERE "stat_date" = ${dayParam} AND ("campaign_id", "status") NOT IN (${keep})`;
}

/** The recording data of calls that changed (never the status or outcome columns). */
const callRecordingSpec: UpdateSpec<CallRow> = {
  table: "calls",
  key: "recording_id",
  columns: [
    { name: "recording_id", type: "text", value: (r) => r.recordingId },
    { name: "vicidial_user", type: "text", value: (r) => r.vicidialUser },
    { name: "lead_id", type: "text", value: (r) => r.leadId },
    { name: "phone", type: "text", value: (r) => r.phone },
    { name: "started_at", type: "timestamptz", value: (r) => r.startedAt },
    { name: "duration_sec", type: "int", value: (r) => r.durationSec },
    { name: "recording_url", type: "text", value: (r) => r.recordingUrl },
  ],
  set: [
    `"vicidial_user" = v."vicidial_user"`,
    `"lead_id" = v."lead_id"`,
    `"phone" = v."phone"`,
    `"started_at" = v."started_at"`,
    `"duration_sec" = v."duration_sec"`,
    `"recording_url" = v."recording_url"`,
    `"synced_at" = now()`,
  ],
  keyOf: (r) => r.recordingId,
};

export const callRecordingUpdateStatements = (rows: readonly CallRow[]) => updateStatements(callRecordingSpec, rows);

export type OutcomeUpdate = { recordingId: string; outcome: CallOutcome; checkedAt: Date };

/**
 * The outcome of calls that still have no status (others are left alone). A null list id keeps
 * the call's own list id. RETURNING tells which calls got their outcome.
 */
const outcomeSpec: UpdateSpec<OutcomeUpdate> = {
  table: "calls",
  key: "recording_id",
  columns: [
    { name: "recording_id", type: "text", value: (r) => r.recordingId },
    { name: "status", type: "text", value: (r) => r.outcome.status },
    { name: "list_id", type: "text", value: (r) => r.outcome.listId },
    { name: "call_length_sec", type: "int", value: (r) => r.outcome.callLengthSec },
    { name: "hangup_reason", type: "text", value: (r) => r.outcome.hangupReason },
    { name: "outcome_checked_at", type: "timestamptz", value: (r) => r.checkedAt },
  ],
  set: [
    `"status" = v."status"`,
    `"list_id" = COALESCE(v."list_id", t."list_id")`,
    `"call_length_sec" = v."call_length_sec"`,
    `"hangup_reason" = v."hangup_reason"`,
    `"outcome_checked_at" = v."outcome_checked_at"`,
    `"synced_at" = now()`,
  ],
  where: `t."status" IS NULL`,
  returning: true,
  keyOf: (r) => r.recordingId,
};

export const outcomeUpdateStatements = (rows: readonly OutcomeUpdate[]) => updateStatements(outcomeSpec, rows);
