// One agent (Task 05).
//   GET /api/agents/:user/timeline?day=   agents.view | agents.view_own   AgentTimelineResponse
//       status bands of the day from live-floor readings, and one mark per call
//   GET /api/live-floor/agents/:user      live_floor.view                 LiveAgentResponse
//       the agent now (same rules as the live floor), today's bands and today's totals
// An agent outside the user's scope answers 404, like an unknown agent. `day` defaults to
// today (Eastern).
import { z } from "zod";
import {
  toVicidialDate,
  vicidialDayRange,
  type AgentTimelineResponse,
  type LiveAgentResponse,
  type StatusBand,
  type TimelineCall,
} from "@vici/shared";
import { notFound } from "../http/errors";
import type { RouteRegistrar } from "../http/route";
import { parseInput } from "../http/validate";
import { agentScope, agentStatsScope, type AgentScope } from "../lib/agent-scope";
import { timesOf } from "../lib/metrics";
import { day, iso, isoOrNull } from "../lib/query";
import { createOutcomeResolver } from "../lib/resolve-outcome";
import { bandsOf, spansOf, SPAN_MAX_GAP_MS, type Band } from "../lib/spans";
import type { ReadingRecord, ReadStore } from "../services/read-store";
import { loadLiveFloor } from "../services/live-floor";
import { allowedUsers, isInScope } from "../services/scope";
import type { DataDeps } from "./data-deps";

const userParams = z.object({ user: z.string().regex(/^[A-Za-z0-9_.@-]{1,40}$/, "is not a VICIdial user") });
const timelineQuery = z.object({ day: day.optional() });

const presentBand = (band: Band): StatusBand => ({ ...band, start: iso(band.start), end: iso(band.end) });

/** The agent's record when the user may see them; otherwise 404. */
async function agentInScope(store: ReadStore, scope: AgentScope, user: string) {
  const users = await allowedUsers(store, scope);
  const [agent] = isInScope(users, user) ? await store.agents([user]) : [];
  if (!agent) throw notFound("no such agent");
  return agent;
}

/** One agent's bands in [start, end): readings up to 2 minutes after `end` close the last one. */
async function bandsBetween(store: ReadStore, user: string, start: Date, end: Date): Promise<StatusBand[]> {
  const readings: ReadingRecord[] = [];
  for await (const batch of store.readings([user], start, new Date(end.getTime() + SPAN_MAX_GAP_MS))) readings.push(...batch);
  return bandsOf(spansOf(readings).filter((span) => span.takenAt < end)).map(presentBand);
}

export function agentDetailRoutes(r: RouteRegistrar, { store, now }: DataDeps): void {
  r.get("/agents/:user/timeline", ["agents.view", "agents.view_own"], async (req, res, { access }) => {
    const { user } = parseInput(userParams, req.params, "params");
    const q = parseInput(timelineQuery, req.query, "query");
    const agent = await agentInScope(store, agentStatsScope(access), user);
    const theDay = q.day ?? toVicidialDate(now());
    const { start, end } = vicidialDayRange(theDay);

    const [bands, calls, mappings, statusNames] = await Promise.all([
      bandsBetween(store, user, start, end),
      store.allCalls({ start, end, users: [user] }, 10_000),
      store.statusMappings(),
      store.statusNames(),
    ]);
    const outcomeOf = createOutcomeResolver(mappings);
    const marks: TimelineCall[] = calls.map((call) => ({
      recordingId: call.recordingId,
      startedAt: iso(call.startedAt),
      durationSec: call.durationSec,
      status: call.status,
      statusName: call.status === null ? null : (statusNames.get(call.status) ?? null),
      outcome: outcomeOf(call.status, call.campaignId),
    }));
    const body: AgentTimelineResponse = { vicidialUser: user, fullName: agent.fullName, day: theDay, bands, calls: marks };
    res.json(body);
  });

  r.get("/live-floor/agents/:user", "live_floor.view", async (req, res, { access }) => {
    const { user } = parseInput(userParams, req.params, "params");
    const agent = await agentInScope(store, agentScope(access), user);
    const at = now();
    const today = toVicidialDate(at);
    const { start } = vicidialDayRange(today);
    const [floor, bands, stats] = await Promise.all([
      loadLiveFloor(store, [user], at),
      bandsBetween(store, user, start, at),
      store.dailyStats(today, today, [user]),
    ]);
    const body: LiveAgentResponse = {
      vicidialUser: user,
      fullName: agent.fullName,
      asOf: isoOrNull(floor.asOf),
      stale: floor.stale,
      agent: floor.agents[0] ?? null,
      bands,
      today: stats[0] ? timesOf(stats[0]) : null,
    };
    res.json(body);
  });
}
