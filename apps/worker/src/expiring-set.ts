// A set whose entries expire (pure: the caller passes the time). The worker keeps the lead ids
// VICIdial did not know for 24 hours in one, so it does not ask for them on every run.
export type ExpiringSet = {
  has(key: string, now: Date): boolean;
  add(key: string, now: Date): void;
  /** Entries that have not expired yet. */
  size(now: Date): number;
};

export function createExpiringSet(ttlMs: number): ExpiringSet {
  const until = new Map<string, number>();
  const prune = (now: Date) => {
    for (const [key, time] of until) if (time <= now.getTime()) until.delete(key);
  };
  return {
    has(key, now) {
      const time = until.get(key);
      return time !== undefined && time > now.getTime();
    },
    add(key, now) {
      prune(now);
      until.set(key, now.getTime() + ttlMs);
    },
    size(now) {
      prune(now);
      return until.size;
    },
  };
}
