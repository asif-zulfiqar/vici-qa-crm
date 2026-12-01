// The "Add user" form (POST /api/admin/users): the request body from what the admin typed.
// The API checks everything again; this only catches obvious mistakes early. Pure, tested.
import type { AdminCreateUserRequest } from "@vici/shared";

export type NewUserForm = { email: string; fullName: string; roleKey: string; team: string; vicidialUser: string };

export const EMPTY_NEW_USER: NewUserForm = { email: "", fullName: "", roleKey: "", team: "", vicidialUser: "" };

/** Field -> message, for the fields that are wrong. Empty when the form can be sent. */
export function newUserProblems(form: NewUserForm): Partial<Record<keyof NewUserForm, string>> {
  const problems: Partial<Record<keyof NewUserForm, string>> = {};
  const email = form.email.trim();
  if (!email) problems.email = "Enter the email the person logs in with.";
  else if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.email = "This is not an email address.";
  if (!form.roleKey) problems.roleKey = "Choose a role.";
  if (form.fullName.trim().length > 100) problems.fullName = "At most 100 characters.";
  if (form.team.trim().length > 64) problems.team = "At most 64 characters.";
  if (form.vicidialUser.trim().length > 64) problems.vicidialUser = "At most 64 characters.";
  return problems;
}

/** The request body: trimmed, email in lower case, empty optional fields left out. */
export function newUserRequest(form: NewUserForm): AdminCreateUserRequest {
  const optional = (value: string) => (value.trim() ? value.trim() : undefined);
  const body: AdminCreateUserRequest = { email: form.email.trim().toLowerCase(), roleKey: form.roleKey };
  const fullName = optional(form.fullName);
  const team = optional(form.team);
  const vicidialUser = optional(form.vicidialUser);
  if (fullName) body.fullName = fullName;
  if (team) body.team = team;
  if (vicidialUser) body.vicidialUser = vicidialUser;
  return body;
}
