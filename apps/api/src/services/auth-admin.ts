// Supabase Auth admin calls (create and delete a login), used only by POST /api/admin/users.
// The only part of the api that uses SUPABASE_SECRET_KEY. The key never leaves the server and
// never appears in a log or an error: errors carry the HTTP status and Supabase's error code only.
//
// Headers (Supabase docs, API keys): a new secret key (sb_secret_...) is not a JWT and goes in
// the `apikey` header only. A legacy service_role key (a JWT, "eyJ...") also needs
// `Authorization: Bearer`.
import { z } from "zod";

export class AuthUserExists extends Error {
  constructor() {
    super("a login with this email already exists");
    this.name = "AuthUserExists";
  }
}

export class AuthAdminError extends Error {
  constructor(
    readonly status: number | null,
    readonly errorCode: string | null,
  ) {
    super(`Supabase Auth answered ${status ?? "nothing"}${errorCode ? ` (${errorCode})` : ""}`);
    this.name = "AuthAdminError";
  }
}

export interface AuthAdmin {
  /** Creates an email + password login, already confirmed. */
  createUser(input: { email: string; password: string }): Promise<{ id: string }>;
  /** Removes a login (to undo a create whose next step failed). A missing user is fine. */
  deleteUser(id: string): Promise<void>;
}

const createdUser = z.looseObject({ id: z.guid() });

/** Supabase's `error_code` (or `code` when it is text), only when it looks like a code. */
export function errorCodeOf(body: unknown): string | null {
  const b = body as { error_code?: unknown; code?: unknown } | null;
  const code = typeof b?.error_code === "string" ? b.error_code : typeof b?.code === "string" ? b.code : null;
  return code !== null && /^[a-z_]{1,60}$/.test(code) ? code : null;
}

export function createSupabaseAuthAdmin(options: {
  supabaseUrl: string;
  secretKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): AuthAdmin {
  const fetchFn = options.fetch ?? fetch;
  const headers: Record<string, string> = {
    apikey: options.secretKey,
    "Content-Type": "application/json",
    ...(options.secretKey.startsWith("eyJ") ? { Authorization: `Bearer ${options.secretKey}` } : {}),
  };

  async function call(method: "POST" | "DELETE", path: string, body?: unknown) {
    let res: Response;
    try {
      res = await fetchFn(`${options.supabaseUrl}/auth/v1${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
        redirect: "error",
      });
    } catch (error) {
      throw new AuthAdminError(null, error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network");
    }
    const text = await res.text().catch(() => "");
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, ok: res.ok, json };
  }

  return {
    async createUser({ email, password }) {
      const { status, ok, json } = await call("POST", "/admin/users", { email, password, email_confirm: true });
      if (!ok) {
        const code = errorCodeOf(json);
        if (code === "email_exists" || code === "user_already_exists") throw new AuthUserExists();
        throw new AuthAdminError(status, code);
      }
      const parsed = createdUser.safeParse(json);
      if (!parsed.success) throw new AuthAdminError(status, "unexpected_answer");
      return { id: parsed.data.id.toLowerCase() };
    },

    async deleteUser(id) {
      const { status, ok, json } = await call("DELETE", `/admin/users/${encodeURIComponent(id)}`);
      if (!ok && status !== 404) throw new AuthAdminError(status, errorCodeOf(json));
    },
  };
}
