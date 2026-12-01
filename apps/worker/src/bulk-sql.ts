// Bulk writes as ONE SQL statement per chunk (pure: builds the statements, runs nothing).
//
// Why: Prisma's `$transaction([...upserts])` sends one statement per row. Over the Supabase
// pooler that is ~200 ms per row from Pakistan, so 25+ rows passed Prisma's 5 s transaction
// limit and the job failed. One `INSERT ... ON CONFLICT DO UPDATE` per 500 rows is one round
// trip per chunk.
//
// Safety:
// - Values are never put into the SQL text: Prisma.sql turns every value into a parameter
//   ($1, $2, ...) with an explicit cast (::text, ::int, ...). Table and column names are fixed
//   constants of this file, never input.
// - Rows are de-duplicated by key (the last one wins): Postgres refuses an ON CONFLICT
//   statement that would touch the same row twice.
// - Rows are sorted by key, so every job locks rows in the same order (no deadlocks between
//   two jobs that write the same rows at the same moment).
import { Prisma } from "@vici/db";

/** At most this many rows per statement (well under Postgres' 65,535 parameters). */
export const CHUNK_SIZE = 500;

export type ColumnType = "text" | "int" | "bool" | "timestamptz" | "date" | "jsonb";

export type Column<R> = { name: string; type: ColumnType; value: (row: R) => unknown };

export type UpsertSpec<R> = {
  table: string;
  columns: readonly Column<R>[];
  /** The natural key: the ON CONFLICT target. */
  conflict: readonly string[];
  /** Columns overwritten from the new row when the key exists. */
  update: readonly string[];
  /** Sets this column to now() on insert and on update (Prisma's @updatedAt columns). */
  touch?: string;
  /** The row's key, for de-duplication and the lock order. */
  key: (row: R) => string;
  /** ON CONFLICT DO NOTHING instead of an update (insert only what is missing). */
  doNothing?: boolean;
};

const ident = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`bad SQL identifier: ${name}`);
  return Prisma.raw(`"${name}"`);
};

const identList = (names: readonly string[]) => Prisma.raw(names.map((n) => `"${n}"`).join(", "));

/** A Date for a `date` column: the calendar day of that UTC midnight ("2026-11-25"). */
const dayText = (value: Date) => value.toISOString().slice(0, 10);

/** One value as a cast parameter. Dates are sent as ISO text, JSON as text, so the cast decides the type. */
export function param(value: unknown, type: ColumnType): Prisma.Sql {
  if (value === null || value === undefined) return Prisma.sql`NULL::${Prisma.raw(type === "bool" ? "boolean" : type)}`;
  switch (type) {
    case "text":
      return Prisma.sql`${String(value)}::text`;
    case "int":
      if (typeof value !== "number" || !Number.isInteger(value)) throw new Error(`not an integer: ${String(value)}`);
      return Prisma.sql`${value}::int`;
    case "bool":
      if (typeof value !== "boolean") throw new Error("not a boolean");
      return Prisma.sql`${value}::boolean`;
    case "timestamptz":
      if (!(value instanceof Date) || Number.isNaN(value.getTime())) throw new Error("not a valid date");
      return Prisma.sql`${value.toISOString()}::timestamptz`;
    case "date":
      if (!(value instanceof Date) || Number.isNaN(value.getTime())) throw new Error("not a valid date");
      return Prisma.sql`${dayText(value)}::date`;
    case "jsonb":
      return Prisma.sql`${JSON.stringify(value)}::jsonb`;
  }
}

/** Last row wins per key; sorted by key (the lock order). */
export function uniqueSorted<R>(rows: readonly R[], key: (row: R) => string): R[] {
  const byKey = new Map<string, R>();
  for (const row of rows) byKey.set(key(row), row);
  return [...byKey.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, row]) => row);
}

export function chunks<T>(items: readonly T[], size: number = CHUNK_SIZE): T[][] {
  if (!Number.isInteger(size) || size < 1) throw new Error("chunk size must be a positive integer");
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The statements for an upsert: one per chunk. No rows -> no statements. */
export function upsertStatements<R>(spec: UpsertSpec<R>, rows: readonly R[], size: number = CHUNK_SIZE): Prisma.Sql[] {
  const names = [...spec.columns.map((c) => c.name), ...(spec.touch ? [spec.touch] : [])];
  for (const name of [...names, ...spec.conflict, ...spec.update]) ident(name); // validates every name
  const conflictTarget = identList(spec.conflict);
  const onConflict = spec.doNothing
    ? Prisma.sql`ON CONFLICT (${conflictTarget}) DO NOTHING`
    : Prisma.sql`ON CONFLICT (${conflictTarget}) DO UPDATE SET ${Prisma.raw(
        [...spec.update, ...(spec.touch ? [spec.touch] : [])].map((n) => `"${n}" = EXCLUDED."${n}"`).join(", "),
      )}`;
  return chunks(uniqueSorted(rows, spec.key), size).map((chunk) => {
    const values = chunk.map((row) => {
      const cells = spec.columns.map((c) => param(c.value(row), c.type));
      return Prisma.sql`(${Prisma.join([...cells, ...(spec.touch ? [Prisma.sql`now()`] : [])])})`;
    });
    return Prisma.sql`INSERT INTO ${ident(spec.table)} (${identList(names)}) VALUES ${Prisma.join(values)} ${onConflict}`;
  });
}

export type UpdateSpec<R> = {
  table: string;
  /** The key column (it must be the first column). */
  key: string;
  columns: readonly Column<R>[];
  /** SET expressions over the target `t` and the new values `v`, e.g. `"status" = v."status"`. */
  set: readonly string[];
  /** Extra condition on the target row, e.g. `t."status" IS NULL`. */
  where?: string;
  /** Adds RETURNING t."<key>" (use with $queryRaw to learn which rows changed). */
  returning?: boolean;
  keyOf: (row: R) => string;
};

/**
 * UPDATE ... FROM (VALUES ...): different values per row, one statement per chunk.
 *   UPDATE "calls" AS t SET "status" = v."status" FROM (VALUES (...),(...)) AS v("recording_id","status")
 *   WHERE t."recording_id" = v."recording_id" [AND <where>] [RETURNING t."recording_id"]
 */
export function updateStatements<R>(spec: UpdateSpec<R>, rows: readonly R[], size: number = CHUNK_SIZE): Prisma.Sql[] {
  if (spec.columns[0]?.name !== spec.key) throw new Error("the key must be the first column");
  for (const name of [spec.table, ...spec.columns.map((c) => c.name)]) ident(name);
  const tail = Prisma.raw(
    `WHERE t."${spec.key}" = v."${spec.key}"${spec.where ? ` AND ${spec.where}` : ""}${spec.returning ? ` RETURNING t."${spec.key}"` : ""}`,
  );
  return chunks(uniqueSorted(rows, spec.keyOf), size).map((chunk) => {
    const values = chunk.map((row) => Prisma.sql`(${Prisma.join(spec.columns.map((c) => param(c.value(row), c.type)))})`);
    return Prisma.sql`UPDATE ${ident(spec.table)} AS t SET ${Prisma.raw(spec.set.join(", "))} FROM (VALUES ${Prisma.join(
      values,
    )}) AS v(${identList(spec.columns.map((c) => c.name))}) ${tail}`;
  });
}
