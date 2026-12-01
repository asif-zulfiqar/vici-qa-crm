// GET /api/alerts/live?team= (live_floor.view), Task 05: agents now over a limit.
//   paused (any pause code)     longer than alerts.pause_max_minutes
//   waiting for a call (READY, CLOSER)  longer than alerts.wait_max_minutes
//   in DISPO                    longer than alerts.dispo_max_minutes
// Same live floor as /api/live-floor (services/live-floor.ts); `stale: true` means the data is
// old, so the alerts may be too.
import { z } from "zod";
import { settingValue, type LiveAlert, type LiveAlertKind, type LiveAlertsResponse } from "@vici/shared";
import type { RouteRegistrar } from "../http/route";
import { parseInput } from "../http/validate";
import { agentScope } from "../lib/agent-scope";
import { isoOrNull, text } from "../lib/query";
import { loadLiveFloor } from "../services/live-floor";
import { allowedUsers } from "../services/scope";
import type { DataDeps } from "./data-deps";

const query = z.object({ team: text.optional() });

const KIND_OF_STATUS: Record<string, LiveAlertKind> = { PAUSED: "pause", READY: "wait", CLOSER: "wait", DISPO: "dispo" };

const SETTING_OF_KIND = {
  pause: "alerts.pause_max_minutes",
  wait: "alerts.wait_max_minutes",
  dispo: "alerts.dispo_max_minutes",
} as const;

export function alertRoutes(r: RouteRegistrar, { store, now }: DataDeps): void {
  r.get("/alerts/live", "live_floor.view", async (req, res, { access }) => {
    const { team } = parseInput(query, req.query, "query");
    const users = await allowedUsers(store, agentScope(access), { team });
    const [floor, stored] = await Promise.all([
      loadLiveFloor(store, users, now()),
      store.settingValues(Object.values(SETTING_OF_KIND)),
    ]);
    const limits = {
      pause: settingValue(SETTING_OF_KIND.pause, stored.get(SETTING_OF_KIND.pause)).value * 60,
      wait: settingValue(SETTING_OF_KIND.wait, stored.get(SETTING_OF_KIND.wait)).value * 60,
      dispo: settingValue(SETTING_OF_KIND.dispo, stored.get(SETTING_OF_KIND.dispo)).value * 60,
    } satisfies Record<LiveAlertKind, number>;

    const alerts: LiveAlert[] = floor.agents.flatMap((agent) => {
      const kind = KIND_OF_STATUS[agent.status];
      if (!kind || agent.secondsInStatus <= limits[kind]) return [];
      return [
        {
          vicidialUser: agent.vicidialUser,
          fullName: agent.fullName,
          userGroup: agent.userGroup,
          kind,
          status: agent.status,
          pauseCode: agent.pauseCode,
          secondsInStatus: agent.secondsInStatus,
          statusStartKnown: agent.statusStartKnown,
          limitSec: limits[kind],
        },
      ];
    });
    alerts.sort(
      (a, b) => b.secondsInStatus - b.limitSec - (a.secondsInStatus - a.limitSec) || a.vicidialUser.localeCompare(b.vicidialUser),
    );
    const body: LiveAlertsResponse = { asOf: isoOrNull(floor.asOf), stale: floor.stale, alerts, limits };
    res.json(body);
  });
}
