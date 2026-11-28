// Turns an API error into the message shown next to a form field. Pure, tested.
//
// The API answers bad input with 400 and a list of issues, each with a path such as
// "body.fullName" or "body.value.agents.startEastern", and a lock-out or duplicate with 409
// and one message. Neither ever contains the value itself.

export type Issue = { path: string; message: string };

/** What a form needs from a failed request (an ApiRequestError has these fields). */
export type Problem = { status: number; code: string; message: string; issues: Issue[] };

const GENERIC = "Something went wrong. Try again.";

/** Reads status, code, message and issues from an error, without importing the API client. */
export function toProblem(error: unknown): Problem {
  if (typeof error === "object" && error !== null) {
    const e = error as { status?: unknown; code?: unknown; message?: unknown; issues?: unknown };
    if (typeof e.status === "number" && typeof e.code === "string" && typeof e.message === "string") {
      const issues = Array.isArray(e.issues)
        ? e.issues.filter(
            (i): i is Issue =>
              typeof i === "object" && i !== null && typeof i.path === "string" && typeof i.message === "string",
          )
        : [];
      return { status: e.status, code: e.code, message: e.message, issues };
    }
  }
  return { status: 0, code: "unknown", message: GENERIC, issues: [] };
}

/** "must not be empty" -> "Must not be empty". */
export function sentence(text: string): string {
  const t = text.trim();
  return t ? t[0]!.toUpperCase() + t.slice(1) : t;
}

/** The first issue at `path` or below it ("body.value.agents" matches "body.value.agents.x"). */
export function issueAt(issues: readonly Issue[], path: string): Issue | undefined {
  return issues.find((i) => i.path === path || i.path.startsWith(`${path}.`));
}

/**
 * The message for one field, e.g. field "fullName" -> issue "body.fullName". A 400 without an
 * issue for this field shows the issues it has; 409 and everything else show the API message.
 */
export function fieldMessage(error: unknown, field: string): string {
  const problem = toProblem(error);
  if (problem.status === 400 && problem.issues.length > 0) {
    const own = issueAt(problem.issues, `body.${field}`);
    if (own) return sentence(own.message);
    return problem.issues.map((i) => `${i.path.replace(/^body\./, "")}: ${i.message}`).join("; ");
  }
  return sentence(problem.message);
}

/**
 * Errors of a whole form: each 400 issue under its own field, a 409 under `conflictField`
 * (the field that causes it, e.g. "key" for a duplicate key), the rest as one general line.
 */
export function formErrors(
  error: unknown,
  fields: readonly string[],
  conflictField?: string,
): { byField: Record<string, string>; general: string | null } {
  if (!error) return { byField: {}, general: null };
  const problem = toProblem(error);
  const byField: Record<string, string> = {};
  const rest: string[] = [];
  if (problem.status === 400 && problem.issues.length > 0) {
    for (const issue of problem.issues) {
      const field = fields.find((f) => issue.path === `body.${f}` || issue.path.startsWith(`body.${f}.`));
      if (field) byField[field] ??= sentence(issue.message);
      else rest.push(`${issue.path.replace(/^body\.?/, "") || "value"}: ${issue.message}`);
    }
  } else if (problem.status === 409 && conflictField) {
    byField[conflictField] = sentence(problem.message);
  } else {
    rest.push(sentence(problem.message));
  }
  return { byField, general: rest.length > 0 ? rest.join("; ") : null };
}

/** Every issue as "path: message" lines, without the "body." prefix (for the JSON editor). */
export function issueLines(error: unknown, prefix = "body."): string[] {
  const problem = toProblem(error);
  if (problem.issues.length === 0) return [sentence(problem.message)];
  return problem.issues.map((i) => {
    const path = i.path.startsWith(prefix) ? i.path.slice(prefix.length) : i.path;
    return path ? `${path}: ${i.message}` : sentence(i.message);
  });
}
