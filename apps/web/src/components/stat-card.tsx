// A KPI card: a small label, a big number, a context line, and an optional trend line.
// StatGrid lays them out: 1 column on phones, 2 on tablets, 4 or 5 on a desktop.
import type { ReactNode } from "react";
import { sparklinePoints } from "@/lib/sparkline";
import { cn } from "@/lib/utils";

const COLUMNS = {
  4: "lg:grid-cols-4",
  5: "lg:grid-cols-3 xl:grid-cols-5",
} as const;

export function StatGrid({ columns = 4, className, children }: { columns?: keyof typeof COLUMNS; className?: string; children: ReactNode }) {
  return <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2", COLUMNS[columns], className)}>{children}</div>;
}

function Sparkline({ values, label }: { values: readonly number[]; label: string }) {
  const points = sparklinePoints(values, 96, 28);
  if (!points) return null;
  return (
    <svg viewBox="0 0 96 28" className="h-7 w-24 shrink-0 overflow-visible text-primary" role="img" aria-label={label}>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function StatCard({
  label,
  value,
  context,
  hint,
  valueClassName,
  trend,
  trendLabel = "Trend",
  className,
}: {
  label: string;
  value: ReactNode;
  /** A short line under the number ("of 12 logged in"). */
  context?: ReactNode;
  /** More about the label, on hover. */
  hint?: string;
  /** E.g. a status colour for the number. */
  valueClassName?: string;
  /** Values over time, oldest first: drawn as a small line. */
  trend?: readonly number[];
  trendLabel?: string;
  className?: string;
}) {
  return (
    <div className={cn("grid min-w-0 gap-1 rounded-xl border bg-card p-4 shadow-xs", className)}>
      <div className="type-label truncate" title={hint}>
        {label}
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className={cn("text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl", valueClassName)}>{value}</div>
        {trend && <Sparkline values={trend} label={trendLabel} />}
      </div>
      {context && <div className="truncate text-xs text-muted-foreground">{context}</div>}
    </div>
  );
}
