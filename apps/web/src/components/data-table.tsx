// The table every page uses: columns defined once for the screen AND for CSV / PDF export.
// - It scrolls inside its own card (never the whole page), with a sticky header; on a laptop
//   a long table also scrolls up and down inside the card. `contain: inline-size` keeps a wide
//   table (long error texts) from widening the page around it.
// - On a phone the first column (agent / time) stays put while the rest scrolls sideways.
// - Rows: hover tint, an optional tone (total, average, problem, muted) and a selected row,
//   all painted with --row-tint (see index.css) so the sticky column keeps the same tint.
// - Density (comfortable / compact) is one choice for all tables, in the user menu.
// Numbers are right-aligned with tabular figures, so digits line up.
import type { ReactNode } from "react";
import { Inbox } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useStoredChoice } from "@/hooks/use-stored-choice";
import { screenColumns, type Column } from "@/lib/columns";
import { tableDensity } from "@/lib/density";
import { cn } from "@/lib/utils";

export type RowTone = "total" | "average" | "problem" | "muted";

const alignClass = (align: Column<unknown>["align"]) => (align === "right" ? "text-right" : "text-left");

/** The first column stays on screen on phones while the table scrolls sideways. */
const STICKY = "max-md:sticky max-md:left-0 max-md:z-10 max-md:shadow-[inset_-1px_0_0_var(--border)]";

export function DataTable<T>({
  columns: allColumns,
  rows,
  rowKey,
  isLoading = false,
  footerRows,
  empty = "Nothing found for these filters.",
  onRowClick,
  rowClassName,
  rowTone,
  isSelected,
  caption,
  scrollY = true,
  className,
}: {
  columns: readonly Column<T>[];
  rows: readonly T[] | undefined;
  rowKey: (row: T) => string;
  isLoading?: boolean;
  /** Totals, shown bold under the rows. */
  footerRows?: readonly T[];
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  /** Extra classes for a row (text only: tints come from rowTone and isSelected). */
  rowClassName?: (row: T) => string | undefined;
  rowTone?: (row: T) => RowTone | undefined;
  /** The row that is open in a drawer. */
  isSelected?: (row: T) => boolean;
  /** For screen readers: what the table shows. */
  caption?: string;
  /** Long tables scroll up and down inside the card on a laptop (sticky header). */
  scrollY?: boolean;
  className?: string;
}) {
  const columns = screenColumns(allColumns);
  const [density] = useStoredChoice(tableDensity);
  const cellY = density === "compact" ? "py-1" : "py-2";

  const cells = (row: T, key: string) =>
    columns.map((c, index) => (
      <td
        key={`${key}-${c.id}`}
        data-sticky-cell={index === 0 ? "" : undefined}
        className={cn("px-3 align-middle whitespace-nowrap", cellY, alignClass(c.align), index === 0 && STICKY, c.className)}
      >
        {c.cell(row)}
      </td>
    ));

  return (
    <div data-slot="data-table" className={cn("min-w-0 overflow-hidden rounded-xl border bg-card shadow-xs [contain:inline-size]", className)}>
      <div className={cn("relative overflow-auto overscroll-x-contain", scrollY && "md:max-h-[calc(100svh-10rem)]")}>
        <table className={cn("w-full caption-bottom text-sm", density === "compact" && "text-[13px]")}>
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr>
              {columns.map((c, index) => (
                <th
                  key={c.id}
                  scope="col"
                  className={cn(
                    "sticky top-0 z-20 h-9 bg-card px-3 text-xs font-medium whitespace-nowrap text-muted-foreground shadow-[inset_0_-1px_0_var(--border)]",
                    alignClass(c.align),
                    index === 0 && "max-md:left-0 max-md:z-30 max-md:shadow-[inset_-1px_-1px_0_var(--border)]",
                    c.className,
                  )}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading &&
              Array.from({ length: 6 }, (_, i) => (
                <tr key={`loading-${i}`} className="border-b last:border-0">
                  {columns.map((c, index) => (
                    <td key={c.id} data-sticky-cell={index === 0 ? "" : undefined} className={cn("px-3 py-2.5", index === 0 && STICKY)}>
                      <Skeleton className={cn("h-4", c.align === "right" ? "ml-auto w-12" : "w-full max-w-28")} />
                    </td>
                  ))}
                </tr>
              ))}
            {!isLoading && rows && rows.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="px-4 py-12">
                  <div className="flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
                    <div className="flex size-9 items-center justify-center rounded-full bg-muted">
                      <Inbox className="size-4" aria-hidden />
                    </div>
                    <div className="max-w-md">{empty}</div>
                  </div>
                </td>
              </tr>
            )}
            {!isLoading &&
              rows?.map((row) => {
                const key = rowKey(row);
                return (
                  <tr
                    key={key}
                    data-tone={rowTone?.(row)}
                    data-selected={isSelected?.(row) ? "" : undefined}
                    className={cn("border-b transition-colors last:border-0", onRowClick && "cursor-pointer", rowClassName?.(row))}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                  >
                    {cells(row, key)}
                  </tr>
                );
              })}
          </tbody>
          {!isLoading && footerRows && footerRows.length > 0 && (
            <tfoot className="font-medium">
              {footerRows.map((row) => (
                <tr key={`footer-${rowKey(row)}`} className="border-t bg-muted [&_td]:bg-muted">
                  {cells(row, `footer-${rowKey(row)}`)}
                </tr>
              ))}
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
