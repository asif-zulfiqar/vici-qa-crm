// "Add user" form and the "choose a new password" page: checks and messages.
import { describe, expect, it } from "vitest";
import { EMPTY_NEW_USER, newUserProblems, newUserRequest } from "../src/lib/new-user";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, passwordChangeError, passwordProblem } from "../src/lib/password";

describe("passwordProblem", () => {
  it("accepts a long enough password typed twice", () => {
    expect(passwordProblem("correct horse 42", "correct horse 42")).toBeNull();
  });

  it("asks for the minimum length", () => {
    expect(passwordProblem("short", "short")).toMatch(`at least ${MIN_PASSWORD_LENGTH}`);
  });

  it("refuses more than 72 bytes (also with multi-byte characters)", () => {
    const long = "a".repeat(MAX_PASSWORD_LENGTH + 1);
    expect(passwordProblem(long, long)).toMatch(`at most ${MAX_PASSWORD_LENGTH}`);
    const wide = "é".repeat(40); // 80 bytes
    expect(passwordProblem(wide, wide)).toMatch("at most");
    const ok = "a".repeat(MAX_PASSWORD_LENGTH);
    expect(passwordProblem(ok, ok)).toBeNull();
  });

  it("refuses spaces at the ends and different confirmations", () => {
    expect(passwordProblem(" abcdefgh", " abcdefgh")).toMatch("space");
    expect(passwordProblem("abcdefgh1", "abcdefgh2")).toMatch("not the same");
  });
});

describe("passwordChangeError", () => {
  it("explains Supabase's codes", () => {
    expect(passwordChangeError({ code: "weak_password", message: "x" })).toMatch("too weak");
    expect(passwordChangeError({ code: "same_password" })).toMatch("different from the temporary");
    expect(passwordChangeError({ code: "reauthentication_needed" })).toMatch("log in again");
    expect(passwordChangeError({ name: "AuthSessionMissingError" })).toMatch("log in again");
    expect(passwordChangeError({ name: "AuthRetryableFetchError", status: 0 })).toMatch("cannot be reached");
  });

  it("falls back to Supabase's own message", () => {
    expect(passwordChangeError({ code: "other", message: "Something else" })).toBe("Something else");
    expect(passwordChangeError({})).toMatch("could not be changed");
  });
});

describe("new user form", () => {
  const form = { ...EMPTY_NEW_USER, email: "  New.Person@Example.TEST ", roleKey: "agent" };

  it("needs an email and a role", () => {
    expect(newUserProblems(EMPTY_NEW_USER)).toEqual({ email: expect.any(String), roleKey: "Choose a role." });
    expect(newUserProblems({ ...form, email: "not-an-email" }).email).toMatch("not an email");
    expect(newUserProblems(form)).toEqual({});
  });

  it("checks the API's lengths", () => {
    expect(newUserProblems({ ...form, fullName: "x".repeat(101) }).fullName).toBeDefined();
    expect(newUserProblems({ ...form, team: "x".repeat(65) }).team).toBeDefined();
    expect(newUserProblems({ ...form, vicidialUser: "x".repeat(65) }).vicidialUser).toBeDefined();
  });

  it("sends a trimmed, lower-case email and leaves out empty fields", () => {
    expect(newUserRequest(form)).toEqual({ email: "new.person@example.test", roleKey: "agent" });
    expect(newUserRequest({ ...form, fullName: " Ann ", team: "agents", vicidialUser: " 1004 " })).toEqual({
      email: "new.person@example.test",
      roleKey: "agent",
      fullName: "Ann",
      team: "agents",
      vicidialUser: "1004",
    });
  });
});
