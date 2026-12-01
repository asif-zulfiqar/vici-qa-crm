// The "choose a new password" page: our own checks before asking Supabase, and Supabase's
// answers in words. Supabase checks the password again (its own minimum length and, when
// switched on, leaked-password checks); our checks only save a round trip. Pure, tested.

/** At least this long. Supabase's own minimum is 6 (project setting); we ask for more. */
export const MIN_PASSWORD_LENGTH = 8;
/** Supabase (bcrypt) uses only the first 72 bytes; longer is refused. */
export const MAX_PASSWORD_LENGTH = 72;

/** What is wrong with the two fields, or null when they can be sent. */
export function passwordProblem(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_LENGTH)
    return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  if (password.trim() !== password) return "Do not start or end the password with a space.";
  if (password !== confirm) return "The two passwords are not the same.";
  return null;
}

/** The parts of a Supabase AuthError we read (code, status, name, message). */
export type AuthErrorLike = { code?: string; status?: number; name?: string; message?: string };

/** A Supabase updateUser error in words the user can act on. */
export function passwordChangeError(error: AuthErrorLike): string {
  switch (error.code) {
    case "weak_password":
      return "This password is too weak or is known from a data leak. Choose a longer one that you do not use anywhere else.";
    case "same_password":
      return "The new password must be different from the temporary one.";
    case "reauthentication_needed":
    case "session_not_found":
    case "session_expired":
      return "Your login is too old to change the password. Log out, log in again with the temporary password, and try again.";
  }
  if (error.name === "AuthSessionMissingError")
    return "Your login has ended. Log out, log in again with the temporary password, and try again.";
  if (error.status === 0 || error.name === "AuthRetryableFetchError")
    return "The login server cannot be reached. Check your connection and try again.";
  return error.message || "The password could not be changed. Try again.";
}
