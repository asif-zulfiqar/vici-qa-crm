// Lock-out protection for user changes (pure, tested). An admin must never be able to lock
// everybody out of user management, by mistake or on purpose:
//   1. nobody can deactivate their own account;
//   2. nobody can take users.manage away from themselves (role change or override);
//   3. after any change at least one active user must still have users.manage.
// Rule 3 cannot be broken by one admin alone (the admin making the change keeps users.manage
// by rules 1 and 2), but it is checked anyway: it is the rule that really matters, and a later
// feature (for example editing a role) could otherwise break it.

/** What the lock-out rules need to know about one user. */
export type ManageState = { active: boolean; canManage: boolean };

export type LockoutCheck = {
  actorId: string;
  targetId: string;
  before: ManageState;
  after: ManageState;
  /** Active users with users.manage after the change, the target included. */
  managersAfter: number;
};

/** null = allowed; otherwise the 409 message. */
export function lockoutProblem({ actorId, targetId, before, after, managersAfter }: LockoutCheck): string | null {
  const self = actorId === targetId;
  if (self && before.active && !after.active) return "you cannot deactivate your own account";
  if (self && before.canManage && !after.canManage) return "you cannot take users.manage away from yourself";
  if (managersAfter < 1)
    return "this would leave no active user who can manage users; give users.manage to someone else first";
  return null;
}
