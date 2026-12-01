// "Choose a new password": the only page for a user who logged in with an admin's temporary
// password (`mustChangePassword` in /api/me). Two steps:
//   1. Supabase changes the password (supabase.auth.updateUser). The browser talks to Supabase
//      directly; our API never sees the password.
//   2. POST /api/me/password-changed clears mustChangePassword. If only this step fails, "Try
//      again" repeats only this step (the password is already changed).
// The password lives only in this form's state and is cleared after step 1; it is never logged.
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import type { MeResponse, PasswordChangedResponse } from "@vici/shared";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { useAuth } from "@/auth/auth-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, passwordChangeError, passwordProblem } from "@/lib/password";
import { supabase } from "@/lib/supabase";

type Step = "form" | "recording" | "record-failed";

export function ChangePasswordPage({ me }: { me: MeResponse }) {
  const { signOut, session } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("form");

  const problem = checked ? passwordProblem(password, confirm) : null;

  /** Step 2: tell our API. On success /api/me no longer asks for a new password. */
  async function recordChange() {
    setStep("recording");
    setError(null);
    try {
      const updated = await api.post<PasswordChangedResponse>("/me/password-changed");
      queryClient.setQueryData<MeResponse>(["me", session?.user.id], updated);
      navigate("/", { replace: true });
    } catch (e) {
      setError(`Your password is changed, but the app could not record it: ${errorMessage(e)}`);
      setStep("record-failed");
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setChecked(true);
    setError(null);
    if (passwordProblem(password, confirm)) return;
    setBusy(true);
    try {
      const { error: authError } = await supabase.auth.updateUser({ password });
      if (authError) {
        setError(passwordChangeError(authError));
        return;
      }
      // Changed in Supabase: forget it here at once.
      setPassword("");
      setConfirm("");
      await recordChange();
    } catch {
      setError(passwordChangeError({ name: "AuthRetryableFetchError", status: 0 }));
    } finally {
      setBusy(false);
    }
  }

  const changed = step !== "form";

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 p-4 sm:p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <KeyRound className="mb-2 size-6 text-muted-foreground" aria-hidden />
          <CardTitle className="text-lg">Choose a new password</CardTitle>
          <CardDescription>
            You logged in with a temporary password from an admin. Choose your own password to continue.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <p className="text-sm">
            Signed in as <span className="font-medium break-all">{me.email}</span>
          </p>

          {changed ? (
            <div className="grid gap-3">
              {error && (
                <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button onClick={() => void recordChange()} disabled={step === "recording"}>
                {step === "recording" ? "Saving…" : "Try again"}
              </Button>
            </div>
          ) : (
            <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-4">
              {/* Lets password managers save the new password for this login. */}
              <input type="email" name="username" autoComplete="username" value={me.email} readOnly hidden />
              <div className="grid gap-2">
                <Label htmlFor="new-password">New password</Label>
                <div className="relative">
                  <Input
                    id="new-password"
                    type={show ? "text" : "password"}
                    autoComplete="new-password"
                    value={password}
                    maxLength={MAX_PASSWORD_LENGTH * 4}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-invalid={Boolean(problem)}
                    aria-describedby="password-rules"
                    className="pr-9"
                    autoFocus
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="absolute top-1/2 right-0.5 -translate-y-1/2"
                    aria-label={show ? "Hide the password" : "Show the password"}
                    aria-pressed={show}
                    onClick={() => setShow((s) => !s)}
                  >
                    {show ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                  </Button>
                </div>
                <p id="password-rules" className="text-xs text-muted-foreground">
                  At least {MIN_PASSWORD_LENGTH} characters. Not the temporary password, and not one you use elsewhere.
                </p>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="confirm-password">New password again</Label>
                <Input
                  id="confirm-password"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirm}
                  maxLength={MAX_PASSWORD_LENGTH * 4}
                  onChange={(e) => setConfirm(e.target.value)}
                  aria-invalid={Boolean(problem)}
                />
              </div>
              {(problem ?? error) && (
                <p role="alert" className="text-sm text-destructive">
                  {problem ?? error}
                </p>
              )}
              <Button type="submit" disabled={busy}>
                {busy ? "Saving…" : "Save new password"}
              </Button>
            </form>
          )}

          <Button variant="ghost" onClick={() => void signOut()} disabled={busy}>
            Log out
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
