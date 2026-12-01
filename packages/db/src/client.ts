// The one shared Prisma client for the api and the worker.
// Prisma 7 talks to Postgres through a "driver adapter": here @prisma/adapter-pg, which uses the
// standard `pg` driver. At runtime we use DATABASE_URL, the Supabase transaction pooler
// (port 6543), which shares a few real database connections between many requests.
//
// Pool settings (pg's defaults are made for a database next door):
// - idleTimeoutMillis 5 min: pg closes an idle connection after 10 s by default. A new one costs
//   several round trips (TCP, TLS, login), about 2 s from Pakistan, so a dashboard that asks
//   every 30-60 s paid that on almost every request.
// - keepAlive: TCP keep-alive, so an idle connection is not silently dropped on the way.
// - connectionTimeoutMillis 15 s: the default 0 waits forever when the database is unreachable.
// - onPoolError: a connection the server closes while idle is logged (the adapter replaces it).
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

export const POOL_OPTIONS = {
  max: 10,
  idleTimeoutMillis: 5 * 60_000,
  connectionTimeoutMillis: 15_000,
  keepAlive: true,
} as const;

const adapter = new PrismaPg(
  { connectionString: process.env.DATABASE_URL, ...POOL_OPTIONS },
  {
    // Only the message: it never holds the connection string.
    onPoolError: (error) => console.error(`database pool: ${error.message}`),
  },
);

export const prisma = new PrismaClient({ adapter });
