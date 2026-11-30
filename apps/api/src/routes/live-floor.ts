// GET /api/live-floor?team= (R5, R6): who is logged in now, their status and for how long.
// Response: LiveFloorResponse (@vici/shared). The rules live in services/live-floor.ts.
import { z } from "zod";
import type { LiveFloorResponse } from "@vici/shared";
import { agentScope } from "../lib/agent-scope";
import { floorSummary } from "../lib/live-floor";
import { isoOrNull, text } from "../lib/query";
import type { RouteRegistrar } from "../http/route";
import { parseInput } from "../http/validate";
import { loadLiveFloor } from "../services/live-floor";
import { allowedUsers } from "../services/scope";
import type { DataDeps } from "./data-deps";

const query = z.object({ team: text.optional() });

export function liveFloorRoutes(r: RouteRegistrar, { store, now }: DataDeps): void {
  r.get("/live-floor", "live_floor.view", async (req, res, { access }) => {
    const { team } = parseInput(query, req.query, "query");
    const users = await allowedUsers(store, agentScope(access), { team });
    const floor = await loadLiveFloor(store, users, now());
    const body: LiveFloorResponse = {
      asOf: isoOrNull(floor.asOf),
      stale: floor.stale,
      agents: floor.agents,
      summary: floorSummary(floor.agents.map((a) => a.status)),
    };
    res.json(body);
  });
}
