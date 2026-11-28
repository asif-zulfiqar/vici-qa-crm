// Chart colours and chrome, the same in every chart. The series colours are a validated
// categorical palette (checked for colour-blind separation on our card surfaces) and live as
// CSS variables in index.css, so light and dark mode each get their own steps.
// Use them in this fixed order and never cycle: past the last slot, fold into "Other".

export const SERIES = [
  "var(--series-1)",
  "var(--series-2)",
  "var(--series-3)",
  "var(--series-4)",
  "var(--series-5)",
  "var(--series-6)",
  "var(--series-7)",
  "var(--series-8)",
] as const;

export const SERIES_OTHER = "var(--series-other)";
export const GRID = "var(--chart-grid)";
export const AXIS = "var(--chart-axis)";
/** The card behind charts: the 2px gap between touching marks. */
export const SURFACE = "var(--card)";

/** Axis ticks: small and muted. */
export const TICK = { fill: AXIS, fontSize: 11 } as const;

/**
 * Colours for a set of keys (pause codes, ...): with more keys than slots, the first
 * `SERIES.length - 1` keys in the given order get a slot and the rest share "Other". The order
 * must not depend on the values, so a filter never repaints a key.
 */
export function colourSlots<K>(keys: readonly K[]): { shown: K[]; folded: K[]; colour: (key: K) => string } {
  const tooMany = keys.length > SERIES.length;
  const shown = tooMany ? keys.slice(0, SERIES.length - 1) : [...keys];
  const folded = tooMany ? keys.slice(SERIES.length - 1) : [];
  const index = new Map(shown.map((k, i) => [k, i] as const));
  return { shown, folded, colour: (key) => SERIES[index.get(key) ?? -1] ?? SERIES_OTHER };
}

/** The data row under the pointer, from Recharts' tooltip payload. */
export function hoveredDatum<T>(active: boolean | undefined, payload: readonly { payload?: unknown }[] | undefined): T | null {
  if (!active || !payload || payload.length === 0) return null;
  return (payload[0]?.payload as T | undefined) ?? null;
}
