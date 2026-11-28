// zod checks for params, query and body. Bad input -> 400 with the problems listed
// (where and what, never the value, so a phone number can never end up in an error).
import { z } from "zod";
import { badRequest, type Issue } from "./errors";

type Where = "params" | "query" | "body";

/** zod issues as { path: "body.value.*.startEastern", message }. */
export function issuesOf(error: z.ZodError, prefix: string): Issue[] {
  return error.issues.map((issue) => ({ path: [prefix, ...issue.path.map(String)].join("."), message: issue.message }));
}

export function parseInput<S extends z.ZodType>(schema: S, value: unknown, where: Where): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw badRequest(`invalid ${where}`, issuesOf(result.error, where));
}
