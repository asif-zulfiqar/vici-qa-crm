// One retry for a write that lost a lock race. Two jobs can write the same rows at the same
// moment (live-floor and agent-stats both write agents); Postgres then stops one of them with a
// deadlock or serialization error. Every bulk write here is idempotent and a failed statement
// is rolled back as a whole, so running it once more is safe.
const RETRY_SQLSTATES = new Set(["40001", "40P01"]); // serialization_failure, deadlock_detected
const RETRY_MESSAGE = /deadlock detected|could not serialize access|write conflict/i;

/** True for a deadlock / serialization / Prisma write-conflict error, anywhere in the cause chain. */
export function isRetryableWriteError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current !== null && typeof current === "object"; depth++) {
    const e = current as { code?: unknown; meta?: { code?: unknown }; message?: unknown; cause?: unknown };
    if (e.code === "P2034") return true; // Prisma: "Transaction failed due to a write conflict or a deadlock"
    if (typeof e.code === "string" && RETRY_SQLSTATES.has(e.code)) return true;
    if (typeof e.meta?.code === "string" && RETRY_SQLSTATES.has(e.meta.code)) return true;
    if (typeof e.message === "string" && RETRY_MESSAGE.test(e.message)) return true;
    current = e.cause;
  }
  return false;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs `work`; on a retryable error waits 100-300 ms and runs it once more. */
export async function withWriteRetry<T>(
  work: () => Promise<T>,
  options: { sleep?: (ms: number) => Promise<void>; random?: () => number } = {},
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!isRetryableWriteError(error)) throw error;
    await (options.sleep ?? defaultSleep)(100 + Math.floor((options.random ?? Math.random)() * 200));
    return work();
  }
}
