// Columns of the agent metrics table (screen, CSV fallback and PDF): one row per agent per
// bucket, then the bucket's total and team average.
import type { MetricPeriod } from "@vici/shared";
import { AgentLink } from "@/components/agent-link";
import { agentLabel } from "@/hooks/use-agents";
import type { Column } from "@/lib/columns";
import { bucketDay, bucketHeader, formatBucket, formatShare, type MetricTableRow } from "@/lib/metrics";
import { formatDuration, formatLength } from "@/lib/time";

const rowName = (r: MetricTableRow) => (r.kind === "total" ? "Total" : r.kind === "average" ? "Team average" : agentLabel(r));

/** Counts: whole numbers, but the team average can be a fraction (12.4 calls). */
const formatCount = (value: number) =>
  value.toLocaleString("en-US", { maximumFractionDigits: Number.isInteger(value) ? 0 : 1 });

const TIMES = [
  { id: "loggedInSec", header: "Logged in" },
  { id: "talkSec", header: "Talk" },
  { id: "pauseSec", header: "Pause" },
  { id: "waitSec", header: "Wait" },
  { id: "dispoSec", header: "Dispo" },
  { id: "deadSec", header: "Dead" },
] as const;

const SHARES = [
  { id: "talkShare", header: "Talk %" },
  { id: "pauseShare", header: "Pause %" },
  { id: "waitShare", header: "Wait %" },
] as const;

export function metricColumns(period: MetricPeriod): Column<MetricTableRow>[] {
  return [
    {
      id: "bucket",
      header: bucketHeader(period),
      cell: (r) => <span className="whitespace-nowrap">{formatBucket(r.bucket, period)}</span>,
      exportValue: (r) => formatBucket(r.bucket, period),
    },
    {
      id: "agent",
      header: "Agent",
      cell: (r) =>
        r.kind === "agent" ? (
          <AgentLink agent={r} day={bucketDay(r.bucket, period)} />
        ) : (
          <span>
            {rowName(r)}
            {r.agents !== null && <span className="text-xs text-muted-foreground"> · {r.agents} agents</span>}
          </span>
        ),
      exportValue: rowName,
    },
    { id: "calls", header: "Calls", align: "right", cell: (r) => formatCount(r.calls), exportValue: (r) => r.calls },
    {
      id: "numbers",
      header: "Numbers dialed",
      align: "right",
      cell: (r) => formatCount(r.numbersDialed),
      exportValue: (r) => r.numbersDialed,
    },
    ...TIMES.map(
      (t): Column<MetricTableRow> => ({
        id: t.id,
        header: t.header,
        align: "right",
        cell: (r) => formatDuration(r[t.id]),
        exportValue: (r) => formatDuration(r[t.id]),
      }),
    ),
    {
      id: "talkPerCall",
      header: "Talk / call",
      align: "right",
      cell: (r) => formatLength(r.talkPerCallSec),
      exportValue: (r) => formatLength(r.talkPerCallSec),
    },
    ...SHARES.map(
      (s): Column<MetricTableRow> => ({
        id: s.id,
        header: s.header,
        align: "right",
        cell: (r) => formatShare(r[s.id]),
        exportValue: (r) => formatShare(r[s.id]),
      }),
    ),
  ];
}

export function metricRowKey(r: MetricTableRow): string {
  return `${r.bucket}|${r.kind}|${r.vicidialUser}`;
}

export function metricRowClass(r: MetricTableRow): string | undefined {
  if (r.kind === "total") return "bg-muted/50 font-medium hover:bg-muted/50";
  if (r.kind === "average") return "bg-muted/20 text-muted-foreground hover:bg-muted/20";
  return undefined;
}
