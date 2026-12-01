// One horizontal bar per item (agent), split into parts (talk / pause / wait, or pause codes).
// Parts are told apart by colour AND the legend (above the chart, see series-legend.tsx); a
// 2px gap in the card colour separates them. The hover box lists every non-zero part of the
// bar under the pointer.
// Series get safe keys (s0, s1, ...) for the chart's CSS colour variables, whatever the data
// key is (a pause code, a status).
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { shortLabel, SURFACE } from "@/lib/chart";
import { TooltipValueRow } from "./chart-tooltip";
import { SeriesLegend } from "./series-legend";

export type StackSeries = { key: string; label: string; colour: string };
/** One bar: its label and a number per series key. */
export type StackDatum = { label: string; values: Record<string, number> };

const ROW_HEIGHT = 32;

export function StackedBars({
  data,
  series,
  formatValue,
  formatTick,
  domainMax,
  labelWidth = 96,
}: {
  data: readonly StackDatum[];
  series: readonly StackSeries[];
  formatValue: (value: number) => string;
  formatTick: (value: number) => string;
  /** A fixed end of the value axis (1 for shares); default: the largest bar. */
  domainMax?: number;
  labelWidth?: number;
}) {
  const slot = (index: number) => `s${index}`;
  const config: ChartConfig = Object.fromEntries(series.map((s, i) => [slot(i), { label: s.label, color: s.colour }]));
  const rows = data.map((d) => ({
    label: d.label,
    ...Object.fromEntries(series.map((s, i) => [slot(i), d.values[s.key] ?? 0])),
  }));

  return (
    <>
      <SeriesLegend items={series.map((s) => ({ label: s.label, colour: s.colour }))} />
      <ChartContainer config={config} className="aspect-auto w-full" style={{ height: Math.max(110, data.length * ROW_HEIGHT + 40) }}>
        <BarChart accessibilityLayer data={rows} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }} barCategoryGap={6}>
          <CartesianGrid horizontal={false} />
          <XAxis
            type="number"
            domain={[0, domainMax ?? "auto"]}
            tickLine={false}
            axisLine={false}
            tickFormatter={(v: number) => formatTick(v)}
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
            content={({ active, payload, label }) => (
              <ChartTooltipContent
                active={active}
                label={label}
                payload={payload?.filter((item) => Number(item.value) > 0)}
                formatter={(value, name, item) => (
                  <TooltipValueRow
                    label={String(config[String(name)]?.label ?? name)}
                    value={formatValue(Number(value))}
                    colour={item.color}
                  />
                )}
              />
            )}
          />
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={slot(i)}
              stackId="stack"
              fill={`var(--color-${slot(i)})`}
              stroke={SURFACE}
              strokeWidth={2}
              maxBarSize={24}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ChartContainer>
    </>
  );
}
