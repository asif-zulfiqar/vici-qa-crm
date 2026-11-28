// One horizontal bar per item (agent), split into parts (talk / pause / wait, or pause codes).
// Parts are told apart by colour AND the legend; a 2px gap in the card colour separates them.
// The hover box lists every part of the bar under the pointer.
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AXIS, GRID, hoveredDatum, SURFACE, TICK } from "@/lib/chart";
import { ChartTooltip } from "./chart-tooltip";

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
}: {
  data: readonly StackDatum[];
  series: readonly StackSeries[];
  formatValue: (value: number) => string;
  formatTick: (value: number) => string;
  /** A fixed end of the value axis (1 for shares); default: the largest bar. */
  domainMax?: number;
}) {
  // Recharts reads flat keys; the "v_" prefix keeps a series key from clashing with "label".
  const rows = data.map((d, index) => ({
    index,
    label: d.label,
    ...Object.fromEntries(series.map((s) => [`v_${s.key}`, d.values[s.key] ?? 0])),
  }));
  return (
    <ResponsiveContainer width="100%" height={Math.max(120, data.length * ROW_HEIGHT + 40)}>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 0 }} barCategoryGap={6}>
        <CartesianGrid horizontal={false} stroke={GRID} />
        <XAxis
          type="number"
          domain={[0, domainMax ?? "auto"]}
          tick={TICK}
          tickLine={false}
          axisLine={{ stroke: AXIS }}
          tickFormatter={(v: number) => formatTick(v)}
        />
        <YAxis type="category" dataKey="label" tick={TICK} tickLine={false} axisLine={false} width={96} />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.6 }}
          isAnimationActive={false}
          content={({ active, payload }) => {
            const row = hoveredDatum<{ index: number }>(active, payload);
            const d = row ? data[row.index] : undefined;
            return (
              <ChartTooltip
                content={
                  d
                    ? {
                        title: d.label,
                        rows: series
                          .filter((s) => (d.values[s.key] ?? 0) > 0)
                          .map((s) => ({ label: s.label, value: formatValue(d.values[s.key] ?? 0), colour: s.colour })),
                      }
                    : null
                }
              />
            );
          }}
        />
        {series.map((s) => (
          <Bar
            key={s.key}
            dataKey={`v_${s.key}`}
            name={s.label}
            stackId="stack"
            fill={s.colour}
            stroke={SURFACE}
            strokeWidth={2}
            maxBarSize={24}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
