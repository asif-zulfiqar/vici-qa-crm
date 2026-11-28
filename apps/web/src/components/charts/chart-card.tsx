// The frame of a chart: title, a short description, an optional legend, and the empty state.
// Every chart sits next to a table with the same numbers (the table view), so nothing is only
// readable from colour or hover.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type LegendItem = { label: string; colour: string };

export function ChartLegend({ items }: { items: readonly LegendItem[] }) {
  if (items.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ backgroundColor: item.colour }} aria-hidden />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

export function ChartCard({
  title,
  description,
  legend,
  isEmpty = false,
  emptyText = "No data for these filters.",
  updating = false,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  legend?: readonly LegendItem[];
  isEmpty?: boolean;
  emptyText?: ReactNode;
  /** A refetch is running: keep the old chart, a little faded. */
  updating?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("grid min-w-0 content-start gap-3 rounded-lg border bg-card p-4", className)}>
      <div className="grid gap-1">
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <div className="text-xs text-muted-foreground">{description}</div>}
        {legend && !isEmpty && <ChartLegend items={legend} />}
      </div>
      {isEmpty ? (
        <div className="flex h-40 items-center justify-center text-center text-sm text-muted-foreground">{emptyText}</div>
      ) : (
        <div className={cn("min-w-0 transition-opacity", updating && "opacity-60")}>{children}</div>
      )}
    </section>
  );
}
