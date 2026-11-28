import { describe, expect, it } from "vitest";
import { sumTimes } from "../src/lib/agent-times";

describe("sumTimes", () => {
  it("adds every time field", () => {
    const row = { calls: 35, loggedInSec: 100, talkSec: 40, pauseSec: 30, waitSec: 10, dispoSec: 15, deadSec: 5 };
    expect(sumTimes([row, { ...row, calls: 5 }])).toEqual({
      calls: 40,
      loggedInSec: 200,
      talkSec: 80,
      pauseSec: 60,
      waitSec: 20,
      dispoSec: 30,
      deadSec: 10,
    });
  });

  it("is all zero for no rows", () => {
    expect(sumTimes([])).toEqual({ calls: 0, loggedInSec: 0, talkSec: 0, pauseSec: 0, waitSec: 0, dispoSec: 0, deadSec: 0 });
  });
});
