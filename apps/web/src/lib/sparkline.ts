// Points of a tiny line chart (a stat card's trend), as an SVG polyline. Pure, tested.

/**
 * "x,y x,y ..." for values drawn in a width x height box, with `pad` px kept free at the top
 * and bottom so the line is not cut. Flat data draws a line in the middle; fewer than two
 * values draw nothing ("").
 */
export function sparklinePoints(values: readonly number[], width: number, height: number, pad = 2): string {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length < 2) return "";
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min;
  const step = width / (finite.length - 1);
  const round = (n: number) => Math.round(n * 10) / 10;
  return finite
    .map((v, i) => {
      const y = span === 0 ? height / 2 : pad + (1 - (v - min) / span) * (height - 2 * pad);
      return `${round(i * step)},${round(y)}`;
    })
    .join(" ");
}
