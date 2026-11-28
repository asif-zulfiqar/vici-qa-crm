// Sums of agent time rows (the totals row under the agents table). Pure, tested.
import type { AgentTimes } from "@vici/shared";

const FIELDS = ["calls", "loggedInSec", "talkSec", "pauseSec", "waitSec", "dispoSec", "deadSec"] as const;

export function sumTimes(rows: readonly AgentTimes[]): AgentTimes {
  const total: AgentTimes = { calls: 0, loggedInSec: 0, talkSec: 0, pauseSec: 0, waitSec: 0, dispoSec: 0, deadSec: 0 };
  for (const row of rows) for (const field of FIELDS) total[field] += row[field];
  return total;
}
