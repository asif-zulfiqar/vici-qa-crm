// One measure per bucket as columns (calls per hour, talk per day, agents logged in per day).
// One series: one colour and no legend (the card title names it). Thin columns, rounded on top.
// shadcn chart: ChartContainer gives the colours (--color-value) and the axis/grid styling.
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { SERIES } from "@/lib/chart";
import { TooltipValueRow } from "./chart-tooltip";

export type ColumnDatum = { key: string; label: string; title: string; value: number };

export function ColumnChart({
  data,
  valueLabel,
  formatValue,
  formatTick = (v) => v.toLocaleString("en-US"),
  height = 220,
  allowDecimals = false,
}: {
  data: readonly ColumnDatum[];
  /** What the value is, for the hover box ("calls"). */
  valueLabel: string;
  formatValue: (value: number) => string;
  formatTick?: (value: number) => string;
  height?: number;
  allowDecimals?: boolean;
}) {
  const config = { value: { label: valueLabel, color: SERIES[0] } } satisfies ChartConfig;
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
      <BarChart accessibilityLayer data={[...data]} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" minTickGap={16} />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={56}
          allowDecimals={allowDecimals}
          tickFormatter={(v: number) => formatTick(v)}
        />
        <ChartTooltip
          isAnimationActive={false}
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => (payload[0]?.payload as ColumnDatum | undefined)?.title}
              formatter={(value) => <TooltipValueRow label={valueLabel} value={formatValue(Number(value))} colour="var(--color-value)" />}
            />
          }
        />
        <Bar dataKey="value" fill="var(--color-value)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
      </BarChart>
    </ChartContainer>
  );
}
