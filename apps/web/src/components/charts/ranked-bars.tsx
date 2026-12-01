// Parts of a whole compared with each other (calls per status, per outcome; conversion per
// agent): one horizontal bar each, largest first, one colour, the value at the bar's end.
import { Bar, BarChart, CartesianGrid, LabelList, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { SERIES, shortLabel } from "@/lib/chart";
import { TooltipValueRow } from "./chart-tooltip";

export type RankedDatum = { key: string; label: string; value: number };

const ROW_HEIGHT = 28;

export function RankedBars({
  data,
  valueLabel,
  formatValue,
  labelWidth = 140,
  domainMax,
}: {
  data: readonly RankedDatum[];
  /** What the value is, for the hover box ("calls"). */
  valueLabel: string;
  formatValue: (value: number) => string;
  labelWidth?: number;
  domainMax?: number;
}) {
  const config = { value: { label: valueLabel, color: SERIES[0] } } satisfies ChartConfig;
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height: Math.max(100, data.length * ROW_HEIGHT + 32) }}>
      <BarChart accessibilityLayer data={[...data]} layout="vertical" margin={{ top: 4, right: 52, bottom: 0, left: 0 }} barCategoryGap={4}>
        <CartesianGrid horizontal={false} />
        <XAxis
          type="number"
          domain={[0, domainMax ?? "auto"]}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => formatValue(v)}
        />
        <YAxis
          type="category"
          dataKey="label"
          tickLine={false}
          axisLine={false}
          width={labelWidth}
          tickFormatter={(v: string) => shortLabel(String(v), Math.floor(labelWidth / 7.5))}
        />
        <ChartTooltip
          isAnimationActive={false}
          content={
            <ChartTooltipContent
              labelFormatter={(_, payload) => (payload[0]?.payload as RankedDatum | undefined)?.label}
              formatter={(value) => <TooltipValueRow label={valueLabel} value={formatValue(Number(value))} colour="var(--color-value)" />}
            />
          }
        />
        <Bar dataKey="value" fill="var(--color-value)" radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false}>
          <LabelList
            dataKey="value"
            position="right"
            className="fill-muted-foreground"
            fontSize={11}
            formatter={(v: unknown) => (typeof v === "number" ? formatValue(v) : "")}
          />
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
