// Probe: `npm run probe -w @vici/shared` (root .env is loaded by the npm script).
// Calls four READ-ONLY functions on the real dialer and prints a short summary:
// counts and agent ids only, no names, phone numbers or URLs.
// Must run from a machine whose IP is whitelisted on the dialer.
//
// With --save it also calls call_dispo_report (read only) for one Eastern day and saves the
// raw answer as test/fixtures/call_dispo_report.txt, the fixture for its parser (Task 03c):
//   npm run probe -w @vici/shared -- --save                    today
//   npm run probe -w @vici/shared -- --save --date=2026-11-28  a past day
// The answer holds campaign ids, status codes and counts only; the API password is removed
// from it anyway. Open the file and check it before committing.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { createVicidialClient } from "../src/vicidial/client";
import { redactSecrets, VicidialError } from "../src/vicidial/errors";
import { createTransport } from "../src/vicidial/transport";
import { isVicidialDate, toVicidialDate } from "../src/time";

const env = z
  .object({
    VICIDIAL_BASE_URL: z.url(),
    VICIDIAL_API_USER: z.string().min(1),
    VICIDIAL_API_PASS: z.string().min(1),
    VICIDIAL_SOURCE: z.string().min(1),
  })
  .safeParse(process.env);

if (!env.success) {
  // Names of the missing variables only, never their values.
  const missing = env.error.issues.map((issue) => issue.path.join(".")).join(", ");
  console.error(`probe FAILED: check these variables in the root .env: ${missing}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const save = args.includes("--save");
const dateArg = args.find((a) => a.startsWith("--date="))?.slice("--date=".length);
const unknown = args.filter((a) => a !== "--save" && !a.startsWith("--date="));
if (unknown.length > 0 || (dateArg !== undefined && (!save || !isVicidialDate(dateArg)))) {
  console.error("probe FAILED: arguments are --save and, with it, --date=YYYY-MM-DD");
  process.exit(1);
}

const options = {
  baseUrl: env.data.VICIDIAL_BASE_URL,
  user: env.data.VICIDIAL_API_USER,
  pass: env.data.VICIDIAL_API_PASS,
  source: env.data.VICIDIAL_SOURCE,
};
const vici = createVicidialClient(options);

const hm = (seconds: number) => `${Math.floor(seconds / 3600)}h${String(Math.floor((seconds % 3600) / 60)).padStart(2, "0")}m`;

let step = "version";
try {
  const version = await vici.version();
  const clockDiff = Math.round((version.serverTime.getTime() - Date.now()) / 1000);
  console.log(
    `version    ${version.version}, build ${version.build}, server TZ ${version.tzOffset}, ` +
      `DST ${version.dst ? "yes" : "no"}, server clock ${clockDiff >= 0 ? "+" : ""}${clockDiff} s vs ours`,
  );

  step = "campaigns_list";
  const campaigns = await vici.campaignsList();
  console.log(`campaigns  ${campaigns.length} (${campaigns.filter((c) => c.active).length} active)`);

  step = "logged_in_agents";
  const agents = await vici.loggedInAgents();
  const floor = agents
    .map((a) => `${a.user} ${a.status}${a.pauseCode ? ` (${a.pauseCode})` : ""}`)
    .join(", ");
  console.log(`logged in  ${agents.length}${agents.length ? `: ${floor}` : ""}`);

  step = "agent_stats_export";
  const today = toVicidialDate();
  const stats = await vici.agentStatsExport(today, today);
  const calls = stats.reduce((sum, s) => sum + s.calls, 0);
  console.log(`stats      ${today} (US Eastern): ${stats.length} agents, ${calls} calls`);
  for (const s of stats) {
    console.log(`  ${s.user.padEnd(6)} calls ${String(s.calls).padStart(4)}   logged in ${hm(s.loggedInSec)}`);
  }

  if (save) {
    step = "call_dispo_report";
    const day = dateArg ?? today;
    const ids = campaigns.map((c) => c.campaignId);
    // The function joins campaigns with "-", so an id with a dash cannot be sent.
    if (ids.length === 0 || ids.some((id) => !/^[A-Za-z0-9_]{1,20}$/.test(id)))
      throw new Error("no campaigns, or a campaign id with characters other than letters, digits and _");
    // The raw answer (the client would parse it): one request, read only.
    const raw = await createTransport(options).call("call_dispo_report", {
      campaigns: ids.join("-"),
      query_date: day,
      end_date: day,
      status_breakdown: "1",
    });
    const text = redactSecrets(raw, [options.pass]);
    if (/^\s*ERROR/i.test(text)) {
      const firstLine = text.trim().split(/\r?\n/)[0]!.slice(0, 200);
      console.error(`call_dispo_report answered an error, nothing saved: ${firstLine}`);
      if (/NO FUNCTION SPECIFIED/i.test(text)) console.error("=> call_dispo_report does not exist on this VICIdial build");
      process.exitCode = 1;
    } else {
      const file = fileURLToPath(new URL("../test/fixtures/call_dispo_report.txt", import.meta.url));
      writeFileSync(file, text);
      const lines = text.trim().split(/\r?\n/);
      console.log(
        `dispo      ${day}: saved ${lines.length} line(s), header has ${lines[0]!.split(",").length} column(s) -> ${file}`,
      );
      console.log("           open the file and check it before committing");
    }
  }
  if (process.exitCode !== 1) console.log("probe OK");
} catch (error) {
  if (error instanceof VicidialError) {
    console.error(`probe FAILED at ${step}: ${error.kind}: ${error.reason}`);
  } else {
    console.error(`probe FAILED at ${step}:`, error instanceof Error ? error.message : error);
  }
  process.exitCode = 1;
}
