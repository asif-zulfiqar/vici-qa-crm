import { describe, expect, it } from "vitest";
import { fieldMessage, formErrors, issueAt, issueLines, sentence, toProblem } from "../src/lib/form-errors";

const badRequest = (issues: { path: string; message: string }[]) => ({
  status: 400,
  code: "bad_request",
  message: "invalid body",
  issues,
});
const conflict = { status: 409, code: "conflict", message: "you cannot deactivate your own account", issues: [] };

describe("toProblem", () => {
  it("reads an API error", () => {
    expect(toProblem(conflict)).toEqual(conflict);
  });

  it("ignores broken issues and unknown errors", () => {
    expect(toProblem({ ...conflict, issues: [{ path: 1 }, null, { path: "body.x", message: "m" }] }).issues).toEqual([
      { path: "body.x", message: "m" },
    ]);
    expect(toProblem(new Error("x"))).toMatchObject({ status: 0, message: "Something went wrong. Try again." });
    expect(toProblem("x").status).toBe(0);
  });
});

describe("fieldMessage", () => {
  it("shows the 400 issue of that field", () => {
    const error = badRequest([
      { path: "body.team", message: "is too long" },
      { path: "body.fullName", message: "must not be empty" },
    ]);
    expect(fieldMessage(error, "fullName")).toBe("Must not be empty");
  });

  it("shows other issues when the field has none", () => {
    expect(fieldMessage(badRequest([{ path: "body.roleKey", message: "is not a role" }]), "team")).toBe(
      "roleKey: is not a role",
    );
  });

  it("shows the 409 message as it is, as a sentence", () => {
    expect(fieldMessage(conflict, "active")).toBe("You cannot deactivate your own account");
  });
});

describe("issueAt and issueLines", () => {
  const issues = [
    { path: "body.value.agents.startEastern", message: "must be HH:MM" },
    { path: "body.value", message: 'must have a "*" entry' },
  ];

  it("finds an issue at a path or below it", () => {
    expect(issueAt(issues, "body.value.agents")?.message).toBe("must be HH:MM");
    expect(issueAt(issues, "body.value.agent")).toBeUndefined();
  });

  it("lists issues without the body prefix", () => {
    expect(issueLines(badRequest(issues))).toEqual(["value.agents.startEastern: must be HH:MM", 'value: must have a "*" entry']);
    expect(issueLines(conflict)).toEqual(["You cannot deactivate your own account"]);
  });
});

describe("formErrors", () => {
  const fields = ["key", "name", "color", "active"];

  it("puts each 400 issue under its field and the rest in one line", () => {
    const result = formErrors(
      badRequest([
        { path: "body.key", message: "must be 2-40 lower-case letters" },
        { path: "body.color", message: 'must be a colour like "#22c55e"' },
        { path: "body", message: "Unrecognized key: \"x\"" },
      ]),
      fields,
    );
    expect(result).toEqual({
      byField: { key: "Must be 2-40 lower-case letters", color: 'Must be a colour like "#22c55e"' },
      general: 'value: Unrecognized key: "x"',
    });
  });

  it("puts a 409 under the field that causes it", () => {
    const dup = { status: 409, code: "conflict", message: "a category with this key already exists", issues: [] };
    expect(formErrors(dup, fields, "key")).toEqual({
      byField: { key: "A category with this key already exists" },
      general: null,
    });
  });

  it("anything else is a general message; no error is nothing", () => {
    expect(formErrors({ status: 404, code: "not_found", message: "no such category", issues: [] }, fields)).toEqual({
      byField: {},
      general: "No such category",
    });
    expect(formErrors(null, fields)).toEqual({ byField: {}, general: null });
  });
});

describe("sentence", () => {
  it("capitalises the first letter", () => {
    expect(sentence("is too long")).toBe("Is too long");
    expect(sentence("")).toBe("");
  });
});
