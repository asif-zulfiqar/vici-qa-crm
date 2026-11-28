// Read-only check of calls without a disposition (Task 03c Step A).
//   npm run outcomes:check -w @vici/worker                  newest 100 calls without a status
//   npm run outcomes:check -w @vici/worker -- --limit=30    newest 30
// One phone_number_log request per phone (one per second). Writes nothing to the database.
// Stop the worker first: two clients mean twice the load on the dialer.
import { config } from "./config";
import { hidePhones } from "./jobs/context";
import { parseCheckArgs, runOutcomesCheck } from "./outcomes-check";
import { setupWorker } from "./setup";

async function main(): Promise<number> {
  const { limit } = parseCheckArgs(process.argv.slice(2));
  const { ctx } = setupWorker();
  try {
    const { text, ok } = await runOutcomesCheck(ctx, {
      limit,
      window: { beforeSec: config.outcomes.matchBeforeSec, afterSec: config.outcomes.matchAfterSec },
      minAgeMs: config.outcomes.minAgeMs,
      progress: (line) => console.log(line),
    });
    console.log(`\n${text}`);
    return ok ? 0 : 1;
  } finally {
    await ctx.store.close();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(`outcomes:check failed: ${hidePhones(error instanceof Error ? error.message : String(error))}`);
    process.exitCode = 1;
  },
);
