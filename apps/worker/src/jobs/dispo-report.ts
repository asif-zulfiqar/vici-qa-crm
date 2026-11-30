// dispo-report: VICIdial's own count of calls per status for one Eastern day
// (call_dispo_report), every 15 minutes for today and nightly for yesterday. The sync health
// page compares it with the calls in our database. Each run replaces the day's rows, because a
// status can drop out of the report (INCALL becomes the final status when the call ends).
import { DISPO_REPORT_CAMPAIGN, toDispoCountRows } from "../rows";
import type { DayJob } from "./context";

export const syncDispoReport: DayJob = async (ctx, day) => {
  const notes: string[] = [];
  const known = await ctx.store.campaignIds();
  const campaigns = known.filter((id) => DISPO_REPORT_CAMPAIGN.test(id));
  if (campaigns.length < known.length)
    notes.push(`call_dispo_report: ${known.length - campaigns.length} campaign(s) with characters it cannot take were left out`);
  if (campaigns.length === 0) {
    // Not a failure: the campaigns job fills the list (every 6 hours, and at start).
    notes.push("call_dispo_report: no campaigns yet, nothing asked");
    return { rows: 0, problems: [], notes };
  }
  const report = await ctx.vici.callDispoReport(day, day, campaigns);
  const rows = await ctx.store.replaceDispoCounts(day, toDispoCountRows(report, day));
  return { rows, problems: [], notes };
};
