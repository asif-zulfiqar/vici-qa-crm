// One line of a chart's hover box, used with shadcn's ChartTooltipContent `formatter`: the
// series colour, its name, and the value WITH its unit ("1:02:03", "42%", "12 calls").
// Text is plain React text (never HTML from the data).
import type { ReactNode } from "react";

export function TooltipValueRow({ label, value, colour }: { label: string; value: string; colour?: string }) {
  return (
    <>
      {colour && <span className="size-2.5 shrink-0 self-center rounded-[2px]" style={{ backgroundColor: colour }} aria-hidden />}
      <div className="flex flex-1 items-center justify-between gap-4 leading-none">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium text-foreground tabular-nums">{value}</span>
      </div>
    </>
  );
}

/**
 * A hover box in the same style as shadcn's ChartTooltipContent, for charts whose rows are not
 * one per series (the scatter shows three facts of one agent). Wrap each TooltipValueRow in a div.
 */
export function ChartTooltipBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-w-44 items-start gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <div className="font-medium">{title}</div>
      <div className="grid gap-1.5 [&>*]:flex [&>*]:items-center [&>*]:gap-2">{children}</div>
    </div>
  );
}
