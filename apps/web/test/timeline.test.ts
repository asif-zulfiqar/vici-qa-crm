import { describe, expect, it } from "vitest";
import { colourSlots, SERIES, SERIES_OTHER, shortLabel } from "../src/lib/chart";
import { hourTicks, positionPct, spanPct, timelineWindow } from "../src/lib/timeline";

const H = 3_600_000;

describe("timelineWindow", () => {
  it("runs from the hour before the first reading to the hour after the last call ends", () => {
    const w = timelineWindow(
      [{ start: "2026-11-25T14:05:00Z", end: "2026-11-25T15:10:00Z" }],
      [{ startedAt: "2026-11-25T16:50:00Z", durationSec: 900 }],
    );
    expect(w).toEqual({ startMs: Date.parse("2026-11-25T14:00:00Z"), endMs: Date.parse("2026-11-25T18:00:00Z") });
  });

  it("is at least one hour, and null without data", () => {
    const w = timelineWindow([{ start: "2026-11-25T14:00:00Z", end: "2026-11-25T14:00:00Z" }], []);
    expect(w).toEqual({ startMs: Date.parse("2026-11-25T14:00:00Z"), endMs: Date.parse("2026-11-25T15:00:00Z") });
    expect(timelineWindow([], [])).toBeNull();
  });

  it("ignores times it cannot read", () => {
    expect(timelineWindow([{ start: "bad", end: "bad" }], [])).toBeNull();
  });
});

describe("positions", () => {
  const w = { startMs: 0, endMs: 4 * H };

  it("places a moment as a percent, clamped to the window", () => {
    expect(positionPct(w, H)).toBe(25);
    expect(positionPct(w, -H)).toBe(0);
    expect(positionPct(w, 9 * H)).toBe(100);
  });

  it("gives a span its left edge and width, never invisible", () => {
    expect(spanPct(w, H, 2 * H)).toEqual({ left: 25, width: 25 });
    expect(spanPct(w, H, H).width).toBeGreaterThan(0);
    expect(spanPct(w, 2 * H, H)).toEqual({ left: 50, width: 0.15 });
  });

  it("ticks every hour up to 12 hours, then every 2 or 3 hours", () => {
    expect(hourTicks(w)).toHaveLength(5);
    expect(hourTicks({ startMs: 0, endMs: 20 * H })).toHaveLength(11);
    expect(hourTicks({ startMs: 0, endMs: 30 * H })).toHaveLength(11);
  });
});

describe("colourSlots", () => {
  it("gives each key its slot in the given order", () => {
    const slots = colourSlots(["BREAK", "LUNCH"]);
    expect(slots.colour("BREAK")).toBe(SERIES[0]);
    expect(slots.colour("LUNCH")).toBe(SERIES[1]);
    expect(slots.folded).toEqual([]);
  });

  it("uses all eight slots for eight keys, and folds the rest into Other past that", () => {
    const eight = colourSlots(["a", "b", "c", "d", "e", "f", "g", "h"]);
    expect(eight.shown).toHaveLength(8);
    expect(eight.colour("h")).toBe(SERIES[7]);

    const nine = colourSlots(["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
    expect(nine.shown).toHaveLength(7);
    expect(nine.folded).toEqual(["h", "i"]);
    expect(nine.colour("i")).toBe(SERIES_OTHER);
  });
});

describe("shortLabel", () => {
  it("keeps short labels and cuts long ones with an ellipsis", () => {
    expect(shortLabel("1004", 14)).toBe("1004");
    expect(shortLabel("1010 · Test agent with a long name", 14)).toBe("1010 · Test a…");
    expect(shortLabel("abcdef", 6)).toBe("abcdef");
  });
});
