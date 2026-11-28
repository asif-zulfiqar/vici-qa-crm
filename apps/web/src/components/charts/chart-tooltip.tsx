// The hover box of every chart: the value first and strong, the series name after it, with a
// short line in the series colour. Text is plain React text (never HTML from the data).
export type TooltipRow = { label: string; value: string; colour?: string };
export type TooltipContent = { title: string; rows: TooltipRow[] };

export function ChartTooltip({ content }: { content: TooltipContent | null }) {
  if (!content) return null;
  return (
    <div className="grid min-w-36 gap-1 rounded-md border bg-popover px-2.5 py-2 text-xs text-popover-foreground shadow-md">
      <div className="font-medium">{content.title}</div>
      {content.rows.map((row) => (
        <div key={row.label} className="flex items-center gap-2">
          {row.colour && <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ backgroundColor: row.colour }} aria-hidden />}
          <span className="font-semibold tabular-nums">{row.value}</span>
          <span className="text-muted-foreground">{row.label}</span>
        </div>
      ))}
    </div>
  );
}
