// store:check: runs every bulk write of the store on the REAL database, twice, and checks that
// nothing is duplicated and the second write updates the first. Everything happens inside ONE
// transaction that is always rolled back: nothing is saved. (If the connection breaks, Postgres
// rolls the open transaction back by itself.)
//   npm run store:check -w @vici/worker
// Stop the worker first, so it does not wait on the same rows. Test rows use "TEST-" ids and
// days in 1999, so they never meet real data. Prints table names and counts only.
import { prisma, type Prisma } from "@vici/db";
import { dayToDbDate, type CallRow } from "./rows";
import { createPrismaStore, type SyncStore } from "./store";

class Rollback extends Error {}

type Check = { name: string; run: (store: SyncStore, db: Prisma.TransactionClient) => Promise<string> };

const DAY = "1999-01-01";
const AT = new Date("1999-01-01T15:00:00.000Z");
const LATER = new Date("1999-01-01T15:30:00.000Z");

/** Throws with a short message when a check fails (no values from the database). */
function expectEqual(what: string, actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error(`${what}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const call = (recordingId: string, durationSec: number): CallRow => ({
  recordingId,
  vicidialUser: "TEST-A1",
  leadId: "TEST-L1",
  phone: "TEST-5550100001",
  startedAt: AT,
  durationSec,
  recordingUrl: "https://recordings.example.test/TEST.mp3",
});

export const CHECKS: Check[] = [
  {
    name: "agents",
    async run(store, db) {
      const rows = [
        { vicidialUser: "TEST-A2", fullName: "Test Two", userGroup: "TEST-G" },
        { vicidialUser: "TEST-A1", fullName: "Test One", userGroup: "TEST-G" },
      ];
      await store.upsertAgents(rows, AT);
      await store.upsertAgents(rows.map((r) => ({ ...r, fullName: `${r.fullName} again` })), null);
      const saved = await db.agent.findMany({ where: { vicidialUser: { startsWith: "TEST-" } }, orderBy: { vicidialUser: "asc" } });
      expectEqual("agents", saved.map((a) => [a.vicidialUser, a.fullName, a.lastSeenAt.toISOString()]), [
        ["TEST-A1", "Test One again", AT.toISOString()],
        ["TEST-A2", "Test Two again", AT.toISOString()],
      ]);
      return "2 rows; written twice; last_seen_at kept when not given";
    },
  },
  {
    name: "agent_daily_stats",
    async run(store, db) {
      const row = (calls: number) => ({
        vicidialUser: "TEST-A1",
        statDate: dayToDbDate(DAY),
        calls,
        talkSec: 10,
        pauseSec: 20,
        waitSec: 30,
        dispoSec: 4,
        deadSec: 1,
        loggedInSec: 65,
        sessions: 1,
        pauses: 2,
        raw: { test: true },
      });
      await store.upsertDailyStats([row(3)]);
      await store.upsertDailyStats([row(5)]);
      const saved = await db.agentDailyStat.findMany({ where: { vicidialUser: "TEST-A1" } });
      expectEqual("daily stats", saved.map((r) => [r.calls, r.raw]), [[5, { test: true }]]);
      return "1 row; updated";
    },
  },
  {
    name: "agent_hour_stats",
    async run(store, db) {
      const row = (calls: number) => ({
        vicidialUser: "TEST-A1",
        statDate: dayToDbDate(DAY),
        hour: 10,
        calls,
        talkSec: 1,
        pauseSec: 2,
        waitSec: 3,
        dispoSec: 4,
        deadSec: 5,
        loggedInSec: 15,
        takenAt: AT,
      });
      await store.upsertHourStats([row(1)]);
      await store.upsertHourStats([row(2)]);
      const saved = await db.agentHourStat.findMany({ where: { vicidialUser: "TEST-A1" } });
      expectEqual("hour stats", saved.map((r) => [r.hour, r.calls]), [[10, 2]]);
      return "1 row; updated";
    },
  },
  {
    name: "campaigns",
    async run(store, db) {
      const row = (active: boolean) => ({ campaignId: "TEST-CAMP", name: "Test", active, dialMethod: "MANUAL", raw: {} });
      await store.upsertCampaigns([row(true)]);
      await store.upsertCampaigns([row(false)]);
      const saved = await db.campaign.findMany({ where: { campaignId: { startsWith: "TEST-" } } });
      expectEqual("campaigns", saved.map((r) => [r.campaignId, r.active]), [["TEST-CAMP", false]]);
      return "1 row; updated";
    },
  },
  {
    name: "lead_status_hits",
    async run(store, db) {
      const row = (currentStatus: string) => ({
        status: "CALLBK",
        callDate: dayToDbDate(DAY),
        leadId: "TEST-L1",
        vicidialUser: "TEST-A1",
        currentStatus,
        phone: "TEST-5550100001",
        listId: "TEST-LIST",
        lastCallAt: AT,
        raw: {},
      });
      await store.upsertLeadStatusHits([row("CALLBK"), row("GVM")]); // same key twice in one batch
      await store.upsertLeadStatusHits([row("XFER")]);
      const saved = await db.leadStatusHit.findMany({ where: { leadId: "TEST-L1" } });
      expectEqual("lead status hits", saved.map((r) => r.currentStatus), ["XFER"]);
      return "1 row (same key twice in one batch, then again); updated";
    },
  },
  {
    name: "callbacks",
    async run(store, db) {
      const row = (status: string) => ({ leadId: "TEST-L1", callbackAt: LATER, vicidialUser: "TEST-A1", status, comments: null, raw: {} });
      await store.upsertCallbacks([row("ACTIVE")]);
      await store.upsertCallbacks([row("INACTIVE")]);
      const saved = await db.callback.findMany({ where: { leadId: "TEST-L1" } });
      expectEqual("callbacks", saved.map((r) => r.status), ["INACTIVE"]);
      return "1 row; updated";
    },
  },
  {
    name: "lead_calls (1,201 rows: 3 chunks)",
    async run(store, db) {
      const rows = Array.from({ length: 1201 }, (_, i) => ({
        phone: `TEST-${String(i).padStart(10, "0")}`,
        callDate: AT,
        vicidialUser: "TEST-A1",
        callStatus: "N",
        lengthSec: i % 2 === 0 ? null : i,
        hangupReason: "AGENT",
        listId: "TEST-LIST",
        leadStatus: "N",
        raw: {},
      }));
      await store.upsertLeadCalls(rows);
      await store.upsertLeadCalls(rows.map((r) => ({ ...r, callStatus: "NI" })));
      const count = await db.leadCall.count({ where: { phone: { startsWith: "TEST-" } } });
      const updated = await db.leadCall.count({ where: { phone: { startsWith: "TEST-" }, callStatus: "NI" } });
      expectEqual("lead calls", [count, updated], [1201, 1201]);
      return "1,201 rows in 3 statements; written twice; updated";
    },
  },
  {
    name: "leads",
    async run(store, db) {
      const row = (status: string) => ({
        leadId: "TEST-L1",
        listId: "TEST-LIST",
        status,
        phone: "TEST-5550100001",
        vendorLeadCode: null,
        sourceId: null,
        firstName: "Test Clinic",
        lastName: null,
        address1: null,
        address2: null,
        city: "Test City",
        state: null,
        postalCode: null,
        email: null,
        calledCount: 1,
        lastLocalCallTime: AT,
        entryDate: null,
        raw: {},
      });
      await store.upsertLeads([row("CALLBK")]);
      await store.upsertLeads([row("XFER")]);
      const saved = await db.lead.findMany({ where: { leadId: { startsWith: "TEST-" } } });
      expectEqual("leads", saved.map((r) => [r.leadId, r.status]), [["TEST-L1", "XFER"]]);
      return "1 row; updated";
    },
  },
  {
    name: "dispo_report_counts",
    async run(store, db) {
      const day = dayToDbDate(DAY);
      await store.replaceDispoCounts(DAY, [
        { statDate: day, campaignId: "TEST-CAMP", status: "N", count: 3 },
        { statDate: day, campaignId: "TEST-CAMP", status: "INCALL", count: 1 },
      ]);
      await store.replaceDispoCounts(DAY, [{ statDate: day, campaignId: "TEST-CAMP", status: "N", count: 4 }]);
      const saved = await db.dispoReportCount.findMany({ where: { statDate: day } });
      expectEqual("dispo counts", saved.map((r) => [r.status, r.count]), [["N", 4]]);
      await store.replaceDispoCounts(DAY, []);
      expectEqual("dispo counts after an empty day", await db.dispoReportCount.count({ where: { statDate: day } }), 0);
      return "replaced: updated, a dropped status removed, an empty day clears";
    },
  },
  {
    name: "calls and outcomes",
    async run(store, db) {
      expectEqual("new", await store.saveCalls([call("TEST-R1", 30), call("TEST-R2", 40)]), 2);
      expectEqual("changed", await store.saveCalls([call("TEST-R1", 31), call("TEST-R2", 40)]), 1);
      const outcome = { status: "N", listId: null, callLengthSec: 22, hangupReason: "CALLER" };
      expectEqual("outcome", await store.saveCallOutcomes([{ recordingId: "TEST-R1", outcome, checkedAt: LATER }]), ["TEST-R1"]);
      expectEqual("outcome again", await store.saveCallOutcomes([{ recordingId: "TEST-R1", outcome, checkedAt: LATER }]), []);
      expectEqual("tries", await store.markOutcomesMissing(["TEST-R1", "TEST-R2", "TEST-R2"], LATER), 1); // R1 has a status
      await store.markOutcomesMissing(["TEST-R2"], LATER);
      const saved = await db.call.findMany({ where: { recordingId: { startsWith: "TEST-" } }, orderBy: { recordingId: "asc" } });
      expectEqual("calls", saved.map((c) => [c.recordingId, c.durationSec, c.status, c.outcomeAttempts]), [
        ["TEST-R1", 31, "N", 0],
        ["TEST-R2", 40, null, 2],
      ]);
      return "insert, changed recording, outcome once, tries only without a status";
    },
  },
  {
    name: "snapshots and status codes",
    async run(store, db) {
      const snapshot = {
        vicidialUser: "TEST-A1",
        takenAt: AT,
        campaignId: "TEST-CAMP",
        status: "PAUSED",
        pauseCode: "TEST",
        subStatus: null,
        leadId: null,
        callId: null,
        callsToday: 0,
      };
      await store.insertSnapshots([snapshot]);
      await store.insertSnapshots([snapshot]);
      await store.addStatusCodes(["TEST-S"]);
      await store.addStatusCodes(["TEST-S"]);
      const counts = [
        await db.agentStatusSnapshot.count({ where: { vicidialUser: "TEST-A1" } }),
        await db.vicidialStatus.count({ where: { status: "TEST-S" } }),
      ];
      expectEqual("snapshots / statuses", counts, [1, 1]);
      return "inserted once each";
    },
  },
];

async function main(): Promise<number> {
  console.log("store:check on the real database: every write twice, then ROLLBACK (nothing is saved)");
  let failed = 0;
  let passed = 0;
  try {
    await prisma.$transaction(
      async (tx) => {
        const store = createPrismaStore(tx);
        for (const check of CHECKS) {
          try {
            const note = await check.run(store, tx);
            console.log(`  ok      ${check.name.padEnd(36)} ${note}`);
            passed++;
          } catch (error) {
            failed++;
            const message = error instanceof Error ? error.message.split("\n").slice(-3).join(" ").slice(0, 400) : String(error);
            console.log(`  FAILED  ${check.name.padEnd(36)} ${message}`);
            // One failed statement aborts the whole Postgres transaction: the next checks cannot run.
            if (!(error instanceof Error && error.message.includes("expected"))) break;
          }
        }
        throw new Rollback();
      },
      { maxWait: 10_000, timeout: 180_000 },
    );
  } catch (error) {
    if (!(error instanceof Rollback)) {
      console.error(`store:check could not finish: ${error instanceof Error ? error.message.slice(0, 400) : String(error)}`);
      return 1;
    }
  } finally {
    await prisma.$disconnect();
  }
  // Count line: a check that did not run (or a line lost on screen) shows here.
  const total = CHECKS.length;
  const skipped = total - passed - failed;
  console.log(
    passed === total
      ? `${passed} of ${total} checks ran and passed; rolled back, nothing was saved`
      : `${passed} of ${total} checks passed, ${failed} FAILED, ${skipped} not run; rolled back, nothing was saved`,
  );
  return passed === total ? 0 : 1;
}

// Only when started as the script, not when imported.
if (process.argv[1]?.replace(/\\/g, "/").endsWith("src/store-check.ts")) {
  main().then((code) => {
    process.exitCode = code;
  });
}
