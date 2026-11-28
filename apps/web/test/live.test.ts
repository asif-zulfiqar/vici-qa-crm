import { describe, expect, it } from "vitest";
import { liveSeconds, minutesOld } from "../src/lib/live";

describe("liveSeconds", () => {
  const received = Date.parse("2026-11-25T15:00:00Z");

  it("counts on from when the data arrived", () => {
    expect(liveSeconds(90, received, received + 12_400, false)).toBe(102);
  });

  it("never counts backwards", () => {
    expect(liveSeconds(90, received, received - 5_000, false)).toBe(90);
  });

  it("does not count when the data is stale", () => {
    expect(liveSeconds(90, received, received + 600_000, true)).toBe(90);
  });
});

describe("minutesOld", () => {
  it("is whole minutes, at least 1", () => {
    const now = Date.parse("2026-11-25T15:10:30Z");
    expect(minutesOld("2026-11-25T15:00:00Z", now)).toBe(10);
    expect(minutesOld("2026-11-25T15:10:10Z", now)).toBe(1);
  });
});
