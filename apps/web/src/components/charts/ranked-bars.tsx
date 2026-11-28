// Parts of a whole compared with each other (calls per status, per outcome; conversion per
// agent): one horizontal bar each, largest first, one colour, the value at the bar's end.
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS, GRID, hoveredDatum, SERIES, TICK } from "@/lib/chart";
import { ChartTooltip } from "./chart-tooltip";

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
  const colour = SERIES[0];
  return (
    <ResponsiveContainer width="100%" height={Math.max(100, data.length * ROW_HEIGHT + 32)}>
      <BarChart data={[...data]} layout="vertical" margin={{ top: 4, right: 48, bottom: 0, left: 0 }} barCategoryGap={4}>
        <CartesianGrid horizontal={false} stroke={GRID} />
        <XAxis
          type="number"
          domain={[0, domainMax ?? "auto"]}
          tick={TICK}
          tickLine={false}
          axisLine={{ stroke: AXIS }}
          tickFormatter={(v: number) => formatValue(v)}
        />
        <YAxis type="category" dataKey="label" tick={TICK} tickLine={false} axisLine={false} width={labelWidth} />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          isAnimationActive={false}
          content={({ active, payload }) => {
            const d = hoveredDatum<RankedDatum>(active, payload);
            return (
              <ChartTooltip content={d ? { title: d.label, rows: [{ label: valueLabel, value: formatValue(d.value), colour }] } : null} />
            );
          }}
        />
        <Bar dataKey="value" name={valueLabel} fill={colour} radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false}>
          <LabelList
            dataKey="value"
            position="right"
            fill="var(--muted-foreground)"
            fontSize={11}
            formatter={(v: unknown) => (typeof v === "number" ? formatValue(v) : "")}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
