// "Add user" (POST /api/admin/users, users.manage): email, full name, role, team, VICIdial
// user. The API makes the login in Supabase with a temporary password and answers it ONCE.
// We show it once with a copy button; it lives only in this dialog's state (never in the query
// cache, the URL or a log) and is gone when the dialog closes. While it shows, clicking outside
// does not close the dialog, so it is not lost by accident.
import { useState, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AdminCreateUserResponse, AdminRole, AdminUsersResponse } from "@vici/shared";
import { Check, Copy, KeyRound, UserPlus } from "lucide-react";
import { PlainSelect } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { adminKeys } from "@/hooks/use-admin";
import { api } from "@/lib/api";
import { formErrors } from "@/lib/form-errors";
import { EMPTY_NEW_USER, newUserProblems, newUserRequest, type NewUserForm } from "@/lib/new-user";

type Created = { userId: string; email: string; password: string };

const FIELDS = ["email", "fullName", "roleKey", "team", "vicidialUser"] as const;

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : (
        hint && <p className="text-xs text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

function PasswordOnce({ created, onDone, onOpenUser }: { created: Created; onDone: () => void; onOpenUser: () => void }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(created.password);
      setCopied("yes");
    } catch {
      // No clipboard (http, blocked): the text is selected, Ctrl+C copies it.
      setCopied("failed");
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <KeyRound className="size-4" aria-hidden />
          Temporary password
        </DialogTitle>
        <DialogDescription>
          Account <span className="font-medium text-foreground">{created.email}</span> is ready. Give this to the person; they
          should change it. It is shown only now.
        </DialogDescription>
      </DialogHeader>
      <div className="flex items-center gap-2">
        <Input
          readOnly
          value={created.password}
          aria-label="Temporary password"
          className="font-mono"
          onFocus={(e) => e.currentTarget.select()}
          autoFocus
        />
        <Button type="button" variant="outline" onClick={() => void copy()} aria-label="Copy the temporary password">
          {copied === "yes" ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied === "yes" ? "Copied" : "Copy"}
        </Button>
      </div>
      {copied === "failed" && (
        <p role="alert" className="text-xs text-muted-foreground">
          The browser did not allow copying. Click the password and press Ctrl+C.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        At the first login the person must choose a new password before they can use the app.
      </p>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onOpenUser}>
          Open the user
        </Button>
        <Button type="button" onClick={onDone}>
          Done
        </Button>
      </DialogFooter>
    </>
  );
}

export function AddUserDialog({
  roles,
  teams,
  agents,
  onOpenUser,
}: {
  roles: readonly AdminRole[];
  teams: readonly string[];
  agents: readonly { value: string; label: string }[];
  onOpenUser: (userId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<NewUserForm>(EMPTY_NEW_USER);
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [created, setCreated] = useState<Created | null>(null);

  const local = checked ? newUserProblems(form) : {};
  const server = formErrors(error, FIELDS, "email");
  const fieldError = (field: keyof NewUserForm) => local[field] ?? server.byField[field];
  const set = (field: keyof NewUserForm) => (value: string) => setForm((f) => ({ ...f, [field]: value }));

  function reset() {
    setForm(EMPTY_NEW_USER);
    setChecked(false);
    setSaving(false);
    setError(null);
    setCreated(null);
  }

  function onOpenChange(next: boolean) {
    // The password shows once: only "Done" or "Open the user" close the dialog then.
    if (!next && created) return;
    setOpen(next);
    if (!next) reset();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setChecked(true);
    setError(null);
    if (Object.keys(newUserProblems(form)).length > 0) return;
    setSaving(true);
    try {
      const res = await api.post<AdminCreateUserResponse>("/admin/users", newUserRequest(form));
      queryClient.setQueryData<AdminUsersResponse>(adminKeys.users, (old) =>
        old ? { items: [...old.items.filter((u) => u.id !== res.user.id), res.user].sort((a, b) => a.email.localeCompare(b.email)) } : old,
      );
      void queryClient.invalidateQueries({ queryKey: adminKeys.users });
      void queryClient.invalidateQueries({ queryKey: adminKeys.roles }); // user counts
      setCreated({ userId: res.user.id, email: res.user.email, password: res.temporaryPassword });
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  function close() {
    setOpen(false);
    reset();
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <UserPlus aria-hidden />
        Add user
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange} disablePointerDismissal={created !== null}>
        <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md" showCloseButton={created === null}>
          {created ? (
            <PasswordOnce
              created={created}
              onDone={close}
              onOpenUser={() => {
                const id = created.userId;
                close();
                onOpenUser(id);
              }}
            />
          ) : (
            <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-4">
              <DialogHeader>
                <DialogTitle>Add user</DialogTitle>
                <DialogDescription>
                  Makes a login with a temporary password. You can change permissions afterwards.
                </DialogDescription>
              </DialogHeader>

              <datalist id="new-user-teams">
                {teams.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
              <datalist id="new-user-agents">
                {agents.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </datalist>

              <Field id="new-user-email" label="Email" error={fieldError("email")}>
                <Input
                  id="new-user-email"
                  type="email"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={254}
                  value={form.email}
                  onChange={(e) => set("email")(e.target.value)}
                  aria-invalid={Boolean(fieldError("email"))}
                  aria-describedby={fieldError("email") ? "new-user-email-error" : undefined}
                  autoFocus
                />
              </Field>
              <Field id="new-user-name" label="Full name (optional)" error={fieldError("fullName")}>
                <Input
                  id="new-user-name"
                  autoComplete="off"
                  maxLength={100}
                  value={form.fullName}
                  onChange={(e) => set("fullName")(e.target.value)}
                  aria-invalid={Boolean(fieldError("fullName"))}
                />
              </Field>
              <Field id="new-user-role" label="Role" error={fieldError("roleKey")}>
                <PlainSelect
                  id="new-user-role"
                  ariaLabel="Role"
                  placeholder="Choose a role"
                  value={form.roleKey || null}
                  options={roles.map((r) => ({ value: r.key, label: r.name }))}
                  onChange={set("roleKey")}
                  className="w-full"
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="new-user-team" label="Team (optional)" error={fieldError("team")} hint="VICIdial user group">
                  <Input
                    id="new-user-team"
                    list="new-user-teams"
                    autoComplete="off"
                    maxLength={64}
                    value={form.team}
                    onChange={(e) => set("team")(e.target.value)}
                    aria-invalid={Boolean(fieldError("team"))}
                  />
                </Field>
                <Field id="new-user-vicidial" label="VICIdial user (optional)" error={fieldError("vicidialUser")} hint="For own stats">
                  <Input
                    id="new-user-vicidial"
                    list="new-user-agents"
                    autoComplete="off"
                    maxLength={64}
                    value={form.vicidialUser}
                    onChange={(e) => set("vicidialUser")(e.target.value)}
                    aria-invalid={Boolean(fieldError("vicidialUser"))}
                  />
                </Field>
              </div>

              {server.general && (
                <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  {server.general}
                </p>
              )}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={close} disabled={saving}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Adding…" : "Add user"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
