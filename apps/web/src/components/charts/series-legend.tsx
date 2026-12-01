// The legend of a chart with several series, in shadcn's ChartLegendContent style, drawn
// above the chart instead of inside it. Inside Recharts the legend is measured once at the
// starting width (320 px); with many items (pause codes) it wraps there, keeps that tall size
// and squeezes the bars to nothing. Outside, it simply wraps with the card.
export type LegendItem = { label: string; colour: string };

export function SeriesLegend({ items }: { items: readonly LegendItem[] }) {
  if (items.length < 2) return null;
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 pb-3 text-xs" aria-label="Legend">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span className="size-2 shrink-0 rounded-[2px]" style={{ backgroundColor: item.colour }} aria-hidden />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
