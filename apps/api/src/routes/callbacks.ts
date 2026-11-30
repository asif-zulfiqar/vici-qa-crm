// GET /api/callbacks?agent=&team= (callbacks.view), Task 05 (R11): callbacks due today,
// upcoming and missed (the time has passed and the lead is still CALLBK; last 30 days), with a
// count per agent. format=csv (with reports.export) for a file.
// Phone, lead id and comments are masked without calls.view_pii. A callback for "anyone" (no
// agent) is shown only to users who see every team.
import { z } from "zod";
import {
  toVicidialDate,
  vicidialDayRange,
  type CallbackItem,
  type CallbacksResponse,
  type CallbackState,
} from "@vici/shared";
import type { RouteRegistrar } from "../http/route";
import { parseInput } from "../http/validate";
import { agentScope } from "../lib/agent-scope";
import { callbackState, MISSED_LOOKBACK_DAYS } from "../lib/callbacks";
import { csvFileName, sendCsv, timeCells, timeHeader } from "../lib/csv";
import { wantsCsv } from "../lib/export";
import { maskPhone } from "../lib/mask";
import { iso, text } from "../lib/query";
import { allowedUsers, isInScope } from "../services/scope";
import type { DataDeps } from "./data-deps";

const query = z.object({ agent: text.optional(), team: text.optional() });

const DAY_MS = 24 * 60 * 60_000;

export function callbackRoutes(r: RouteRegistrar, { store, now }: DataDeps): void {
  r.get("/callbacks", "callbacks.view", async (req, res, { access }) => {
    const q = parseInput(query, req.query, "query");
    const csv = wantsCsv(req, access);
    const users = await allowedUsers(store, agentScope(access), { agent: q.agent, team: q.team });
    const filtered = q.agent !== undefined || q.team !== undefined;
    const at = now();
    const today = vicidialDayRange(toVicidialDate(at));
    const since = new Date(today.start.getTime() - MISSED_LOOKBACK_DAYS * DAY_MS);

    const callbacks = (users?.length === 0 ? [] : await store.callbacksSince(since)).filter((c) =>
      c.vicidialUser === null ? users === null && !filtered : isInScope(users, c.vicidialUser),
    );
    const [states, agents] = await Promise.all([
      store.leadStates(callbacks.map((c) => c.leadId)),
      store.agents([...new Set(callbacks.flatMap((c) => (c.vicidialUser ? [c.vicidialUser] : [])))]),
    ]);
    const nameOf = new Map(agents.map((a) => [a.vicidialUser, a.fullName]));
    const canSeePii = access.permissions.has("calls.view_pii");

    const lists: Record<CallbackState, CallbackItem[]> = { due_today: [], upcoming: [], missed: [] };
    for (const c of callbacks) {
      const leadState = states.get(c.leadId) ?? null;
      const state = callbackState(c, leadState?.status ?? null, at, today.end);
      if (state === null) continue;
      const phone = leadState?.phone ?? null;
      lists[state].push({
        leadId: canSeePii ? c.leadId : null,
        leadMasked: !canSeePii,
        phone: canSeePii ? phone : maskPhone(phone),
        callbackAt: iso(c.callbackAt),
        vicidialUser: c.vicidialUser,
        fullName: c.vicidialUser ? (nameOf.get(c.vicidialUser) ?? null) : null,
        status: c.status,
        comments: canSeePii ? c.comments : null,
        state,
      });
    }
    // Missed: the most recent first. Due today and upcoming: the soonest first.
    lists.missed.reverse();

    const perAgent = new Map<string, { dueToday: number; upcoming: number; missed: number }>();
    const count = (item: CallbackItem, key: "dueToday" | "upcoming" | "missed") => {
      const user = item.vicidialUser ?? "";
      const entry = perAgent.get(user) ?? { dueToday: 0, upcoming: 0, missed: 0 };
      entry[key]++;
      perAgent.set(user, entry);
    };
    lists.due_today.forEach((i) => count(i, "dueToday"));
    lists.upcoming.forEach((i) => count(i, "upcoming"));
    lists.missed.forEach((i) => count(i, "missed"));

    const body: CallbacksResponse = {
      asOf: iso(at),
      dueToday: lists.due_today,
      upcoming: lists.upcoming,
      missed: lists.missed,
      perAgent: [...perAgent.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        // "" = callbacks for anyone (no agent).
        .map(([user, counts]) => ({ vicidialUser: user, fullName: user ? (nameOf.get(user) ?? null) : null, ...counts })),
    };
    if (!csv) {
      res.json(body);
      return;
    }
    const items = [...body.missed, ...body.dueToday, ...body.upcoming];
    await sendCsv(
      res,
      {
        name: "callbacks",
        header: ["state", ...timeHeader("callback"), "agent", "name", "lead", "phone", "callback status", "comments"],
        rows: items.map((i) => [i.state, ...timeCells(i.callbackAt), i.vicidialUser, i.fullName, i.leadId, i.phone, i.status, i.comments]),
      },
      csvFileName("callbacks", toVicidialDate(at)),
    );
  });
}
