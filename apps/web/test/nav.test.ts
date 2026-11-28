import { describe, expect, it } from "vitest";
import { agentPath, firstAllowedPath, NAV_ITEMS, visibleNav } from "../src/lib/nav";
import { hasAny } from "../src/lib/permissions";

describe("visibleNav", () => {
  it("shows only the pages the user has a permission for", () => {
    expect(visibleNav(["calls.view", "sync.view"]).map((i) => i.id)).toEqual(["calls", "dispositions", "sync"]);
  });

  it("agents.view_own alone is enough for the agent pages", () => {
    expect(visibleNav(["agents.view_own"]).map((i) => i.id)).toEqual(["agents", "metrics", "pauses"]);
  });

  it("hr.view opens the time sheet only", () => {
    expect(visibleNav(["hr.view"]).map((i) => i.id)).toEqual(["timesheet"]);
  });

  it("transfers.view and callbacks.view open results and callbacks", () => {
    expect(visibleNav(["transfers.view", "callbacks.view"]).map((i) => i.id)).toEqual(["callbacks", "results"]);
  });

  it("an admin with every permission sees every page", () => {
    const all = [...new Set(NAV_ITEMS.flatMap((i) => i.anyOf))];
    expect(visibleNav(all)).toHaveLength(NAV_ITEMS.length);
  });

  it("permissions without a page (e.g. qa.view) show nothing", () => {
    expect(visibleNav(["qa.view"])).toEqual([]);
  });

  it("every page has its own path", () => {
    expect(new Set(NAV_ITEMS.map((i) => i.path)).size).toBe(NAV_ITEMS.length);
  });
});

describe("firstAllowedPath", () => {
  it("is the first page in menu order", () => {
    expect(firstAllowedPath(["sync.view", "calls.view"])).toBe("/calls");
  });

  it("is null when no page is allowed", () => {
    expect(firstAllowedPath([])).toBeNull();
  });
});

describe("agentPath", () => {
  it("links to the agent, with a day when given", () => {
    expect(agentPath("1004")).toBe("/agents/1004");
    expect(agentPath("1004", "2026-11-25")).toBe("/agents/1004?day=2026-11-25");
  });

  it("encodes characters that do not belong in a path", () => {
    expect(agentPath("a/b c")).toBe("/agents/a%2Fb%20c");
  });
});

describe("hasAny", () => {
  it("needs only one of the keys", () => {
    expect(hasAny(["agents.view_own"], ["agents.view", "agents.view_own"])).toBe(true);
    expect(hasAny(["calls.view"], ["agents.view", "agents.view_own"])).toBe(false);
  });
});
