// One measure per bucket as columns (calls per hour, talk per day, agents logged in per day).
// One series: one colour and no legend (the card title names it). Thin columns, rounded on top.
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS, GRID, hoveredDatum, SERIES, TICK } from "@/lib/chart";
import { ChartTooltip } from "./chart-tooltip";

export type ColumnDatum = { key: string; label: string; title: string; value: number };

export function ColumnChart({
  data,
  valueLabel,
  formatValue,
  formatTick = (v) => v.toLocaleString("en-US"),
  height = 200,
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
  const colour = SERIES[0];
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={[...data]} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis
          dataKey="label"
          tick={TICK}
          tickLine={false}
          axisLine={{ stroke: AXIS }}
          interval="preserveStartEnd"
          minTickGap={12}
        />
        <YAxis
          tick={TICK}
          tickLine={false}
          axisLine={false}
          width={56}
          allowDecimals={allowDecimals}
          tickFormatter={(v: number) => formatTick(v)}
        />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          isAnimationActive={false}
          content={({ active, payload }) => {
            const d = hoveredDatum<ColumnDatum>(active, payload);
            return (
              <ChartTooltip
                content={d ? { title: d.title, rows: [{ label: valueLabel, value: formatValue(d.value), colour }] } : null}
              />
            );
          }}
        />
        <Bar dataKey="value" name={valueLabel} fill={colour} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
