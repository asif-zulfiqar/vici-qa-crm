// The frame of a chart: title, a short description, and the empty state.
// Every chart sits next to a table with the same numbers (the table view), so nothing is only
// readable from colour or hover. Legends are inside the charts (shadcn ChartLegend).
import type { ReactNode } from "react";
import { ChartColumn } from "lucide-react";
import { cn } from "@/lib/utils";

export function ChartCard({
  title,
  description,
  isEmpty = false,
  emptyText = "No data for these filters.",
  updating = false,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  isEmpty?: boolean;
  emptyText?: ReactNode;
  /** A refetch is running: keep the old chart, a little faded. */
  updating?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("grid min-w-0 content-start gap-4 rounded-xl border bg-card p-4 shadow-xs", className)}>
      <div className="grid gap-1">
        <h2 className="type-section-title">{title}</h2>
        {description && <div className="text-xs text-muted-foreground">{description}</div>}
      </div>
      {isEmpty ? (
        <div className="flex h-40 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
          <ChartColumn className="size-5" aria-hidden />
          {emptyText}
        </div>
      ) : (
        <div className={cn("min-w-0 transition-opacity", updating && "opacity-60")}>{children}</div>
      )}
    </section>
  );
}
