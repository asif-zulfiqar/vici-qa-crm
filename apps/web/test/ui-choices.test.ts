// Remembered choices (theme, density), the sidebar cookie and the date-range picker helpers.
import { describe, expect, it, vi } from "vitest";
import { clickDay, dateToDay, dayToDate, formatDayRange } from "../src/lib/date-range";
import { parseDensity } from "../src/lib/density";
import { sidebarOpenFromCookie } from "../src/lib/sidebar-state";
import { sparklinePoints } from "../src/lib/sparkline";
import { createStoredChoice } from "../src/lib/stored-choice";
import { parseThemeChoice, resolveTheme } from "../src/lib/theme";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    data,
  };
}

describe("theme", () => {
  it("reads only light or dark, anything else is system", () => {
    expect(parseThemeChoice("dark")).toBe("dark");
    expect(parseThemeChoice("light")).toBe("light");
    expect(parseThemeChoice(null)).toBe("system");
    expect(parseThemeChoice("blue")).toBe("system");
  });

  it("follows the computer only for system", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});

describe("density", () => {
  it("is comfortable unless compact was chosen", () => {
    expect(parseDensity("compact")).toBe("compact");
    expect(parseDensity(null)).toBe("comfortable");
    expect(parseDensity("tiny")).toBe("comfortable");
  });
});

describe("createStoredChoice", () => {
  it("reads the stored value once and remembers a new one", () => {
    const storage = memoryStorage({ k: "compact" });
    const choice = createStoredChoice("k", parseDensity, () => storage);
    expect(choice.get()).toBe("compact");
    choice.set("comfortable");
    expect(choice.get()).toBe("comfortable");
    expect(storage.data.get("k")).toBe("comfortable");
  });

  it("tells subscribers about a change, and stops after unsubscribe", () => {
    const choice = createStoredChoice("k", parseDensity, () => memoryStorage());
    const listener = vi.fn();
    const unsubscribe = choice.subscribe(listener);
    choice.set("compact");
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    choice.set("comfortable");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("works when storage is blocked", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    const choice = createStoredChoice("k", parseDensity, () => blocked);
    expect(choice.get()).toBe("comfortable");
    choice.set("compact");
    expect(choice.get()).toBe("compact");
  });
});

describe("sidebarOpenFromCookie", () => {
  it("is open unless the cookie says false", () => {
    expect(sidebarOpenFromCookie("")).toBe(true);
    expect(sidebarOpenFromCookie("a=1; sidebar_state=false")).toBe(false);
    expect(sidebarOpenFromCookie("sidebar_state=true; a=1")).toBe(true);
    expect(sidebarOpenFromCookie("my_sidebar_state=false")).toBe(true);
  });
});

describe("date range picker", () => {
  it("turns days into local dates and back", () => {
    const date = dayToDate("2026-11-25")!;
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()]).toEqual([2026, 10, 25, 0]);
    expect(dateToDay(date)).toBe("2026-11-25");
    expect(dateToDay(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(dayToDate("2026-13-01")).toBeNull();
  });

  it("starts a new range on the first click and finishes it on the second", () => {
    const first = clickDay(null, "2026-11-20");
    expect(first).toEqual({ draft: { from: "2026-11-20" }, apply: null });
    expect(clickDay(first.draft, "2026-11-25")).toEqual({ draft: null, apply: { from: "2026-11-20", to: "2026-11-25" } });
  });

  it("turns a backwards pick around and allows one day", () => {
    expect(clickDay({ from: "2026-11-25" }, "2026-11-20").apply).toEqual({ from: "2026-11-20", to: "2026-11-25" });
    expect(clickDay({ from: "2026-11-25" }, "2026-11-25").apply).toEqual({ from: "2026-11-25", to: "2026-11-25" });
  });

  it("names the range on the button", () => {
    expect(formatDayRange("2026-11-25", "2026-11-25")).toBe("Nov 25, 2026");
    expect(formatDayRange("2026-11-19", "2026-11-25")).toBe("Nov 19 – Nov 25, 2026");
    expect(formatDayRange("2025-12-30", "2026-01-02")).toBe("Dec 30, 2025 – Jan 2, 2026");
  });
});

describe("sparklinePoints", () => {
  it("draws nothing for fewer than two values", () => {
    expect(sparklinePoints([], 96, 28)).toBe("");
    expect(sparklinePoints([5], 96, 28)).toBe("");
  });

  it("spreads the values over the width, highest at the top", () => {
    expect(sparklinePoints([0, 10], 100, 20, 0)).toBe("0,20 100,0");
    expect(sparklinePoints([0, 5, 10], 100, 20, 0)).toBe("0,20 50,10 100,0");
  });

  it("draws flat data in the middle and skips non-numbers", () => {
    expect(sparklinePoints([3, 3, Number.NaN, 3], 90, 20)).toBe("0,10 45,10 90,10");
  });
});
