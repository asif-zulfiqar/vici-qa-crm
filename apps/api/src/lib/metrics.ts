// Pure rules of the metrics routes (Task 05): ratios, hour values, contacts.
import type { AgentMetricValues, AgentTimes, ResultValues } from "@vici/shared";

export const ZERO_TIMES: AgentTimes = {
  calls: 0,
  loggedInSec: 0,
  talkSec: 0,
  pauseSec: 0,
  waitSec: 0,
  dispoSec: 0,
  deadSec: 0,
};

const TIME_KEYS = Object.keys(ZERO_TIMES) as (keyof AgentTimes)[];

export function addTimes(a: AgentTimes, b: AgentTimes): AgentTimes {
  const sum = { ...ZERO_TIMES };
  for (const key of TIME_KEYS) sum[key] = a[key] + b[key];
  return sum;
}

/** Keeps only the AgentTimes fields of a bigger record. */
export function timesOf(record: AgentTimes): AgentTimes {
  const times = { ...ZERO_TIMES };
  for (const key of TIME_KEYS) times[key] = record[key];
  return times;
}

const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null);

/** The times plus the derived values every agents-metrics row shows. */
export function agentValues(times: AgentTimes, numbersDialed: number): AgentMetricValues {
  return {
    ...times,
    numbersDialed,
    talkPerCallSec: ratio(times.talkSec, times.calls),
    talkShare: ratio(times.talkSec, times.loggedInSec),
    pauseShare: ratio(times.pauseSec, times.loggedInSec),
    waitShare: ratio(times.waitSec, times.loggedInSec),
  };
}

/** The average agent of a bucket: every value divided by the number of agents. */
export function averageTimes(total: AgentTimes, agents: number): AgentTimes {
  if (agents <= 0) return { ...ZERO_TIMES };
  const average = { ...ZERO_TIMES };
  for (const key of TIME_KEYS) average[key] = total[key] / agents;
  return average;
}

/** A stored hour row: the agent's CUMULATIVE day totals at the last reading of that hour. */
export type CumulativeHour = AgentTimes & { vicidialUser: string; statDate: string; hour: number };

/**
 * Per-hour values from cumulative rows: an hour's value = its totals minus the previous stored
 * hour of the same agent and day (the first stored hour of a day: its totals). A missed hour
 * merges into the next stored one. A drop (VICIdial recounting) gives 0, never a negative.
 */
export function hourValues(rows: readonly CumulativeHour[]): CumulativeHour[] {
  const sorted = [...rows].sort(
    (a, b) => a.vicidialUser.localeCompare(b.vicidialUser) || a.statDate.localeCompare(b.statDate) || a.hour - b.hour,
  );
  const out: CumulativeHour[] = [];
  let previous: CumulativeHour | null = null;
  for (const row of sorted) {
    const sameDay = previous && previous.vicidialUser === row.vicidialUser && previous.statDate === row.statDate;
    const value = { ...row };
    for (const key of TIME_KEYS) value[key] = Math.max(0, row[key] - (sameDay ? previous![key] : 0));
    out.push(value);
    previous = row;
  }
  return out;
}

/** Category keys of calls that did not reach a person (from the default categories). */
export type ContactRule = { nonContactKeys: ReadonlySet<string> };

/** successes, contacts and conversion of a set of calls, from their outcome categories. */
export function resultValues(outcomes: readonly ({ key: string; isSuccess: boolean } | null)[], rule: ContactRule): ResultValues {
  let successes = 0;
  let contacts = 0;
  for (const outcome of outcomes) {
    if (outcome === null) continue; // no category: not a contact
    if (outcome.isSuccess) successes++;
    if (!rule.nonContactKeys.has(outcome.key)) contacts++;
  }
  return { calls: outcomes.length, successes, contacts, conversion: ratio(successes, contacts) };
}
