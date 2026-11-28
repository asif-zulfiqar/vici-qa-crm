// GET /api/outcome-categories: the light list for the Calls page's outcome dropdown.
import { describe, expect, it } from "vitest";
import { emptyData } from "./fake-store";
import { ids, testApp, tokenFor } from "./fakes";
import { serve } from "./http";

function data() {
  return {
    ...emptyData(),
    categories: [
      { key: "no_answer", name: "No answer", color: null, isSuccess: false, active: true, sortOrder: 5 },
      { key: "appointment_set", name: "Appointment set", color: "#22c55e", isSuccess: true, active: true, sortOrder: 1 },
      { key: "old_sale", name: "Old sale", color: null, isSuccess: true, active: false, sortOrder: 5 },
      { key: "callback", name: "Callback", color: "#3b82f6", isSuccess: false, active: true, sortOrder: 2 },
    ],
  };
}

describe("GET /api/outcome-categories", () => {
  it("needs calls.view", async () => {
    const call = await serve(testApp({}, data()).app);
    expect((await call("/api/outcome-categories", { token: tokenFor(ids.agent) })).status).toBe(403);
    expect((await call("/api/outcome-categories")).status).toBe(401);
  });

  it("lists every category by sort order, then name, inactive ones included", async () => {
    const call = await serve(testApp({}, data()).app);
    // The team lead has calls.view but no admin permission.
    const res = await call("/api/outcome-categories", { token: tokenFor(ids.lead) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      items: [
        { key: "appointment_set", name: "Appointment set", color: "#22c55e", isSuccess: true, active: true },
        { key: "callback", name: "Callback", color: "#3b82f6", isSuccess: false, active: true },
        { key: "no_answer", name: "No answer", color: null, isSuccess: false, active: true },
        { key: "old_sale", name: "Old sale", color: null, isSuccess: true, active: false },
      ],
    });
  });

  it("answers an empty list when there are no categories", async () => {
    const call = await serve(testApp().app);
    const res = await call("/api/outcome-categories", { token: tokenFor(ids.manager) });
    expect(await res.json()).toEqual({ items: [] });
  });
});
