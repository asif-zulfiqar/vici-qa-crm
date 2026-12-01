// Bulk SQL (pure): casts, chunks, de-duplication, lock order, the statements of every table,
// the retry rule, and the batching of outcome writes in the calls job. No database: the
// statements are checked as text + values (store:check runs them on the real Postgres).
import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@vici/db";
import { parseRecordingLookup } from "@vici/shared";
import { chunks, param, uniqueSorted, upsertStatements, type UpsertSpec } from "../src/bulk-sql";
import { syncCalls } from "../src/jobs/calls";
import {
  agentStatements,
  callRecordingUpdateStatements,
  dailyStatStatements,
  dispoCountStatements,
  dispoStaleDeleteStatement,
  leadCallStatements,
  outcomeUpdateStatements,
} from "../src/store-sql";
import { isRetryableWriteError, withWriteRetry } from "../src/write-retry";
import { fakeContext } from "./fakes";
import { fixture } from "./helpers";

/** The SQL with $1, $2, ... placeholders (what Postgres receives). */
const text = (sql: Prisma.Sql) => sql.text;

describe("param: every value is a cast parameter", () => {
  it("casts each type and converts dates and JSON to text", () => {
    const at = new Date("2026-11-25T15:30:00.000Z");
    expect([text(param("x", "text")), param("x", "text").values]).toEqual(["$1::text", ["x"]]);
    expect(param(5, "int").values).toEqual([5]);
    expect(param(true, "bool").text).toBe("$1::boolean");
    expect(param(at, "timestamptz").values).toEqual(["2026-11-25T15:30:00.000Z"]);
    expect([param(new Date("2026-11-25T00:00:00.000Z"), "date").text, param(new Date("2026-11-25T00:00:00.000Z"), "date").values]).toEqual([
      "$1::date",
      ["2026-11-25"],
    ]);
    expect(param({ a: 1 }, "jsonb").values).toEqual(['{"a":1}']);
  });

  it("null is a typed NULL without a parameter; wrong values throw", () => {
    expect([param(null, "int").text, param(null, "int").values]).toEqual(["NULL::int", []]);
    expect(param(undefined, "bool").text).toBe("NULL::boolean");
    expect(() => param(1.5, "int")).toThrow("not an integer");
    expect(() => param("5", "int")).toThrow("not an integer");
    expect(() => param("yes", "bool")).toThrow("not a boolean");
    expect(() => param(new Date("nope"), "timestamptz")).toThrow("not a valid date");
  });
});

describe("chunks, de-duplication and order", () => {
  it("splits into chunks of at most 500", () => {
    expect(chunks([], 500)).toEqual([]);
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(() => chunks([1], 0)).toThrow();
  });

  it("keeps the last row per key and sorts by key (the lock order)", () => {
    const rows = [
      { k: "b", v: 1 },
      { k: "a", v: 2 },
      { k: "b", v: 3 },
    ];
    expect(uniqueSorted(rows, (r) => r.k)).toEqual([
      { k: "a", v: 2 },
      { k: "b", v: 3 },
    ]);
  });
});

type Row = { id: string; n: number | null };
const spec: UpsertSpec<Row> = {
  table: "things",
  columns: [
    { name: "id", type: "text", value: (r) => r.id },
    { name: "n", type: "int", value: (r) => r.n },
  ],
  conflict: ["id"],
  update: ["n"],
  touch: "synced_at",
  key: (r) => r.id,
};

describe("upsertStatements", () => {
  it("one INSERT ... ON CONFLICT DO UPDATE with now() for the touched column", () => {
    const [statement, ...rest] = upsertStatements(spec, [
      { id: "b", n: 2 },
      { id: "a", n: null },
    ]);
    expect(rest).toEqual([]);
    expect(text(statement!)).toBe(
      'INSERT INTO "things" ("id", "n", "synced_at") VALUES ($1::text,NULL::int,now()),($2::text,$3::int,now()) ' +
        'ON CONFLICT ("id") DO UPDATE SET "n" = EXCLUDED."n", "synced_at" = EXCLUDED."synced_at"',
    );
    expect(statement!.values).toEqual(["a", "b", 2]);
  });

  it("no rows: no statement; 1,201 rows: 3 statements of 500, 500 and 201 rows", () => {
    expect(upsertStatements(spec, [])).toEqual([]);
    const rows = Array.from({ length: 1201 }, (_, i) => ({ id: `id${String(i).padStart(4, "0")}`, n: i }));
    const statements = upsertStatements(spec, rows);
    expect(statements.map((s) => s.values.length / 2)).toEqual([500, 500, 201]);
    // Still in key order across chunks.
    expect(statements[1]!.values[0]).toBe("id0500");
  });

  it("the same key twice in one batch becomes one row (Postgres refuses to touch a row twice)", () => {
    const [statement] = upsertStatements(spec, [
      { id: "a", n: 1 },
      { id: "a", n: 2 },
    ]);
    expect(statement!.values).toEqual(["a", 2]);
  });

  it("DO NOTHING when asked, and refuses an unsafe identifier", () => {
    expect(text(upsertStatements({ ...spec, doNothing: true }, [{ id: "a", n: 1 }])[0]!)).toMatch(/ON CONFLICT \("id"\) DO NOTHING$/);
    expect(() => upsertStatements({ ...spec, table: 'things"; DROP TABLE x; --' }, [{ id: "a", n: 1 }])).toThrow("bad SQL identifier");
  });
});

describe("the store's statements", () => {
  it("agents: last_seen_at only from the live floor, in user order", () => {
    const rows = [
      { vicidialUser: "1006", fullName: "1006", userGroup: "agents" },
      { vicidialUser: "1001", fullName: "1001", userGroup: "agents" },
    ];
    const seen = new Date("2026-11-25T15:30:00.000Z");
    const [withSeen] = agentStatements(rows, seen);
    expect(text(withSeen!)).toBe(
      'INSERT INTO "agents" ("vicidial_user", "full_name", "user_group", "last_seen_at") VALUES ' +
        "($1::text,$2::text,$3::text,$4::timestamptz),($5::text,$6::text,$7::text,$8::timestamptz) " +
        'ON CONFLICT ("vicidial_user") DO UPDATE SET "full_name" = EXCLUDED."full_name", "user_group" = EXCLUDED."user_group", "last_seen_at" = EXCLUDED."last_seen_at"',
    );
    expect(withSeen!.values.filter((_, i) => i % 4 === 0)).toEqual(["1001", "1006"]);
    const [noSeen] = agentStatements(rows, null);
    expect(text(noSeen!)).not.toContain("last_seen_at");
  });

  it("daily stats: the day as a date, raw as JSON, synced_at = now()", () => {
    const [statement] = dailyStatStatements([
      {
        vicidialUser: "1004",
        statDate: new Date("2026-11-25T00:00:00.000Z"),
        calls: 3,
        talkSec: 1,
        pauseSec: 2,
        waitSec: 3,
        dispoSec: 4,
        deadSec: 5,
        loggedInSec: 15,
        sessions: 1,
        pauses: 2,
        raw: { user: "1004" },
      },
    ]);
    expect(text(statement!)).toContain('ON CONFLICT ("vicidial_user", "stat_date") DO UPDATE SET "calls" = EXCLUDED."calls"');
    expect(text(statement!)).toContain("$2::date");
    expect(text(statement!)).toContain("$12::jsonb,now())");
    expect(statement!.values.slice(0, 2)).toEqual(["1004", "2026-11-25"]);
  });

  it("lead calls: the phone is a parameter, never in the SQL text", () => {
    const [statement] = leadCallStatements([
      {
        phone: "5550100001",
        callDate: new Date("2026-11-19T15:27:44.000Z"),
        vicidialUser: "1004",
        callStatus: "N",
        lengthSec: null,
        hangupReason: "CALLER",
        listId: "178",
        leadStatus: "DAIR",
        raw: {},
      },
    ]);
    expect(text(statement!)).not.toContain("5550100001");
    expect(statement!.values).toContain("5550100001");
    expect(text(statement!)).toContain('ON CONFLICT ("phone", "call_date", "vicidial_user")');
  });

  it("dispo counts: upsert, then delete the day's other statuses (or all of them)", () => {
    const day = new Date("2026-11-25T00:00:00.000Z");
    const rows = [{ statDate: day, campaignId: "MAIN", status: "N", count: 14 }];
    expect(text(dispoCountStatements(rows)[0]!)).toContain('ON CONFLICT ("stat_date", "campaign_id", "status") DO UPDATE SET "count"');
    const stale = dispoStaleDeleteStatement(day, rows);
    expect(text(stale)).toBe(
      'DELETE FROM "dispo_report_counts" WHERE "stat_date" = $1::date AND ("campaign_id", "status") NOT IN (($2::text, $3::text))',
    );
    expect(stale.values).toEqual(["2026-11-25", "MAIN", "N"]);
    expect(text(dispoStaleDeleteStatement(day, []))).toBe('DELETE FROM "dispo_report_counts" WHERE "stat_date" = $1::date');
  });

  it("outcomes: only calls without a status; a null list id keeps the call's own; returns the changed ids", () => {
    const [statement] = outcomeUpdateStatements([
      {
        recordingId: "7485",
        outcome: { status: "N", listId: null, callLengthSec: 22, hangupReason: "CALLER" },
        checkedAt: new Date("2026-11-19T18:00:00.000Z"),
      },
    ]);
    expect(text(statement!)).toBe(
      'UPDATE "calls" AS t SET "status" = v."status", "list_id" = COALESCE(v."list_id", t."list_id"), ' +
        '"call_length_sec" = v."call_length_sec", "hangup_reason" = v."hangup_reason", ' +
        '"outcome_checked_at" = v."outcome_checked_at", "synced_at" = now() ' +
        "FROM (VALUES ($1::text,$2::text,NULL::text,$3::int,$4::text,$5::timestamptz)) " +
        'AS v("recording_id", "status", "list_id", "call_length_sec", "hangup_reason", "outcome_checked_at") ' +
        'WHERE t."recording_id" = v."recording_id" AND t."status" IS NULL RETURNING t."recording_id"',
    );
  });

  it("changed recordings: never the status columns", () => {
    const [statement] = callRecordingUpdateStatements([
      {
        recordingId: "7485",
        vicidialUser: "1004",
        leadId: "754974",
        phone: "5550100001",
        startedAt: new Date("2026-11-19T15:27:36.000Z"),
        durationSec: 30,
        recordingUrl: "https://203.0.113.10/RECORDINGS/MP3/x.mp3",
      },
    ]);
    expect(text(statement!)).not.toMatch(/"status"|outcome/);
    expect(text(statement!)).toContain('"synced_at" = now()');
  });
});

describe("retry on a lost lock race", () => {
  it("knows deadlock, serialization and Prisma write-conflict errors, also inside causes", () => {
    expect(isRetryableWriteError({ code: "P2034" })).toBe(true);
    expect(isRetryableWriteError({ code: "P2010", meta: { code: "40P01" } })).toBe(true);
    expect(isRetryableWriteError(new Error("wrapped", { cause: { code: "40001" } }))).toBe(true);
    expect(isRetryableWriteError(new Error("ERROR: deadlock detected"))).toBe(true);
    expect(isRetryableWriteError({ code: "P2002" })).toBe(false); // unique violation: a real error
    expect(isRetryableWriteError(new Error("connection refused"))).toBe(false);
    expect(isRetryableWriteError(null)).toBe(false);
  });

  it("runs once more after 100-300 ms, then gives up with the second error", async () => {
    const sleep = vi.fn(async () => undefined);
    let tries = 0;
    await expect(
      withWriteRetry(
        async () => {
          tries++;
          if (tries === 1) throw { code: "P2034" };
          return "ok";
        },
        { sleep, random: () => 0.5 },
      ),
    ).resolves.toBe("ok");
    expect(sleep).toHaveBeenCalledWith(200);

    tries = 0;
    await expect(
      withWriteRetry(
        async () => {
          tries++;
          throw new Error(`deadlock detected ${tries}`);
        },
        { sleep },
      ),
    ).rejects.toThrow("deadlock detected 2");
    expect(tries).toBe(2);
  });

  it("does not retry other errors", async () => {
    let tries = 0;
    await expect(
      withWriteRetry(async () => {
        tries++;
        throw new Error("syntax error");
      }),
    ).rejects.toThrow("syntax error");
    expect(tries).toBe(1);
  });
});

describe("calls job: outcome writes in batches", () => {
  it("120 phones without a log row: tries written in 3 batches (50, 50, 20), not 120 writes", async () => {
    const [template] = parseRecordingLookup(fixture("recording_lookup.json"));
    const recordings = Array.from({ length: 120 }, (_, i) => ({
      ...template!,
      recordingId: `r${i}`,
      phone: `5550100${String(i).padStart(3, "0")}`,
      leadId: null,
    }));
    const { ctx, tables } = fakeContext({
      now: new Date("2026-11-19T18:00:00Z"),
      vici: {
        recordingLookup: async (user: string) => (user === "1004" ? recordings : []),
        phoneNumberLog: async () => [],
      },
    });
    await ctx.store.insertSnapshots([
      {
        vicidialUser: "1004",
        takenAt: new Date("2026-11-19T15:00:00Z"),
        campaignId: "MAIN",
        status: "INCALL",
        pauseCode: null,
        subStatus: null,
        leadId: null,
        callId: null,
        callsToday: 1,
      },
    ]);
    const batches: number[] = [];
    const markOutcomesMissing = ctx.store.markOutcomesMissing.bind(ctx.store);
    ctx.store.markOutcomesMissing = async (ids, at) => {
      batches.push(ids.length);
      return markOutcomesMissing(ids, at);
    };
    await syncCalls(ctx, "2026-11-19");
    expect(batches).toEqual([50, 50, 20]);
    expect([...tables.calls.values()].every((c) => c.outcomeAttempts === 1)).toBe(true);
  });
});
