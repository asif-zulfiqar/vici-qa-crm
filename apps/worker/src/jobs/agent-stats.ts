// agent-stats: time totals per agent for one Eastern day (every 5 min for today).
// For TODAY it also keeps the cumulative totals of the current Eastern hour in
// agent_hour_stats (a later run in the same hour overwrites the row). The api turns those into
// per-hour values. Past days (the nightly re-sync, sync:once --date) never touch the hours:
// the totals of a past day say nothing about one of its hours.
import { toVicidialDate, vicidialHour } from "@vici/shared";
import { toAgentRows, toDailyStatRows, toHourStatRows } from "../rows";
import type { DayJob } from "./context";

export const syncAgentStats: DayJob = async (ctx, day) => {
  // The moment of the reading, taken once: the day check and the hour use the same instant.
  const takenAt = ctx.now();
  const stats = await ctx.vici.agentStatsExport(day, day);
  let rows =
    (await ctx.store.upsertDailyStats(toDailyStatRows(stats, day))) +
    // No last_seen_at here: stats for a past day do not mean "seen now".
    (await ctx.store.upsertAgents(toAgentRows(stats), null));
  if (toVicidialDate(takenAt) === day)
    rows += await ctx.store.upsertHourStats(toHourStatRows(stats, day, vicidialHour(takenAt), takenAt));
  return { rows, problems: [], notes: [] };
};
