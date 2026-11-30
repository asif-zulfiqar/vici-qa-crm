// Lead history (Task 05, scope: lead history).
//   GET /api/leads/:leadId               calls.view   LeadResponse
//   GET /api/calls/:recordingId/lead     calls.view   LeadResponse (for users who never see a lead id)
// The history is VICIdial's call log of the lead's phone (lead_calls). Only calls by agents in
// the user's scope are listed; a lead with no call in the scope answers 404 (unless the user
// sees every team). Without calls.view_pii the lead's personal fields are hidden (see LeadInfo).
import { z } from "zod";
import {
  DEFAULT_MATCH_WINDOW,
  matchCallLog,
  type LeadCall,
  type LeadInfo,
  type LeadResponse,
} from "@vici/shared";
import { notFound } from "../http/errors";
import type { RouteRegistrar } from "../http/route";
import { parseInput } from "../http/validate";
import { agentScope } from "../lib/agent-scope";
import { maskPhone } from "../lib/mask";
import { iso, isoOrNull, recordingIdParams } from "../lib/query";
import { createOutcomeResolver } from "../lib/resolve-outcome";
import type { CallRecord, LeadRecord, ReadStore } from "../services/read-store";
import { allowedUsers, isInScope } from "../services/scope";
import type { DataDeps } from "./data-deps";

const leadParams = z.object({ leadId: z.string().regex(/^\d{1,20}$/, "is not a lead id") });

/** "5550100001" -> the forms VICIdial may store it in (with and without the leading 1). */
export function phoneForms(phones: (string | null)[]): string[] {
  const forms = new Set<string>();
  for (const phone of phones) {
    if (!phone) continue;
    const digits = phone.replace(/\D/g, "");
    if (digits === "") continue;
    const last10 = digits.slice(-10);
    forms.add(phone);
    forms.add(digits);
    forms.add(last10);
    if (last10.length === 10) forms.add(`1${last10}`);
  }
  return [...forms];
}

export function presentLead(lead: LeadRecord, canSeePii: boolean, statusName: string | null): LeadInfo {
  const hide = <T>(value: T) => (canSeePii ? value : null);
  return {
    leadId: canSeePii ? lead.leadId : null,
    piiMasked: !canSeePii,
    listId: lead.listId,
    status: lead.status,
    statusName,
    phone: canSeePii ? lead.phone : maskPhone(lead.phone),
    firstName: hide(lead.firstName),
    lastName: hide(lead.lastName),
    address1: hide(lead.address1),
    address2: hide(lead.address2),
    city: lead.city,
    state: lead.state,
    postalCode: hide(lead.postalCode),
    email: hide(lead.email),
    vendorLeadCode: hide(lead.vendorLeadCode),
    sourceId: lead.sourceId,
    calledCount: lead.calledCount,
    lastLocalCallTime: isoOrNull(lead.lastLocalCallTime),
    entryDate: isoOrNull(lead.entryDate),
  };
}

/**
 * Builds the answer from the lead (or null), our calls of it (already in scope) and the scope.
 */
async function leadHistory(
  store: ReadStore,
  input: { leadId: string | null; lead: LeadRecord | null; ourCalls: CallRecord[]; users: string[] | null; canSeePii: boolean },
): Promise<LeadResponse> {
  const { lead, ourCalls, users, canSeePii } = input;
  const [mappings, statusNames] = await Promise.all([store.statusMappings(), store.statusNames()]);
  const outcomeOf = createOutcomeResolver(mappings);
  const nameOf = (status: string | null) => (status === null ? null : (statusNames.get(status) ?? null));

  const phones = phoneForms([lead?.phone ?? null, ...ourCalls.map((c) => c.phone)]);
  const rows = (await store.leadCalls(phones)).filter((row) => isInScope(users, row.vicidialUser));

  // Our recording of each log row: the same agent's call matched by the sync's own rule.
  const logRows = rows.map((row) => ({
    user: row.vicidialUser,
    phoneNumber: row.phone,
    callDate: row.callDate,
    callStatus: row.callStatus,
    lengthSec: row.lengthSec,
    hangupReason: row.hangupReason,
    listId: row.listId,
  }));
  const recordingOf = new Map<string, CallRecord>();
  for (const call of ourCalls) {
    const match = matchCallLog({ user: call.vicidialUser, startedAt: call.startedAt, phone: call.phone }, logRows, DEFAULT_MATCH_WINDOW);
    if (match) recordingOf.set(`${call.vicidialUser} ${match.callDate.getTime()}`, call);
  }

  const calls: LeadCall[] = rows.map((row) => {
    const ours = recordingOf.get(`${row.vicidialUser} ${row.callDate.getTime()}`) ?? null;
    return {
      callDate: iso(row.callDate),
      vicidialUser: row.vicidialUser,
      status: row.callStatus,
      statusName: nameOf(row.callStatus),
      outcome: outcomeOf(row.callStatus, ours?.campaignId ?? null),
      lengthSec: row.lengthSec,
      hangupReason: row.hangupReason,
      listId: row.listId,
      recordingId: ours?.recordingId ?? null,
    };
  });

  const callbacks = input.leadId ? await store.callbacksOfLead(input.leadId) : [];
  // A callback of another team stays hidden; one for "anyone" (no agent) only with every team.
  const callback = callbacks.find((c) => (c.vicidialUser === null ? users === null : isInScope(users, c.vicidialUser))) ?? null;

  const newest = calls[0] ?? null;
  const oldest = calls.at(-1) ?? null;
  return {
    lead: lead ? presentLead(lead, canSeePii, nameOf(lead.status)) : null,
    timesDialed: calls.length,
    calls,
    firstStatus: oldest?.status ?? null,
    latestStatus: newest?.status ?? null,
    totalTalkSec: calls.reduce((sum, c) => sum + (c.lengthSec ?? 0), 0),
    latestCallTalkSec: newest?.lengthSec ?? null,
    callback: callback
      ? {
          callbackAt: iso(callback.callbackAt),
          vicidialUser: callback.vicidialUser,
          status: callback.status,
          comments: canSeePii ? callback.comments : null,
        }
      : null,
  };
}

export function leadRoutes(r: RouteRegistrar, { store }: DataDeps): void {
  r.get("/leads/:leadId", "calls.view", async (req, res, { access }) => {
    const { leadId } = parseInput(leadParams, req.params, "params");
    const users = await allowedUsers(store, agentScope(access));
    const [lead, allCalls] = await Promise.all([store.lead(leadId), store.callsOfLead(leadId)]);
    const ourCalls = allCalls.filter((c) => isInScope(users, c.vicidialUser));
    // Deny by default: a lead is visible through a call in the scope (or to every-team users).
    if (users === null ? !lead && allCalls.length === 0 : ourCalls.length === 0) throw notFound("no such lead");
    const body = await leadHistory(store, {
      leadId,
      lead,
      ourCalls,
      users,
      canSeePii: access.permissions.has("calls.view_pii"),
    });
    res.json(body);
  });

  r.get("/calls/:recordingId/lead", "calls.view", async (req, res, { access }) => {
    const { recordingId } = parseInput(recordingIdParams, req.params, "params");
    const users = await allowedUsers(store, agentScope(access));
    const call = await store.call(recordingId);
    if (!call || !isInScope(users, call.vicidialUser)) throw notFound("no such call");
    const lead = call.leadId ? await store.lead(call.leadId) : null;
    const ourCalls = call.leadId
      ? (await store.callsOfLead(call.leadId)).filter((c) => isInScope(users, c.vicidialUser))
      : [call];
    const body = await leadHistory(store, {
      leadId: call.leadId,
      lead,
      ourCalls,
      users,
      canSeePii: access.permissions.has("calls.view_pii"),
    });
    res.json(body);
  });
}
