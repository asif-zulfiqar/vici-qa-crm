// One user in a drawer: account fields and per-permission overrides (R21). Every field saves
// on its own, so the API's answer (400 issue or 409 lock-out message) shows right under the
// field that was changed. Changes work on the user's very next request.
import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AdminPermissionsResponse, AdminRole, AdminUser, AdminUsersResponse } from "@vici/shared";
import { useCurrentUser } from "@/auth/auth-context";
import { FieldStatus, FormRow, InlineTextField, PlainSelect, Segmented } from "@/components/form-field";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { adminKeys } from "@/hooks/use-admin";
import { agentLabel, useAgents } from "@/hooks/use-agents";
import { useSave } from "@/hooks/use-save";
import { api } from "@/lib/api";
import { formatStamp } from "@/lib/time";
import { cn } from "@/lib/utils";

type Change = { roleKey?: string; fullName?: string | null; vicidialUser?: string | null; team?: string | null; active?: boolean };

/** Writes the user the API answered with into the list, and refreshes what depends on it. */
function useApplyUser() {
  const queryClient = useQueryClient();
  const me = useCurrentUser();
  return (user: AdminUser) => {
    queryClient.setQueryData<AdminUsersResponse>(adminKeys.users, (old) =>
      old ? { items: old.items.map((u) => (u.id === user.id ? user : u)) } : old,
    );
    void queryClient.invalidateQueries({ queryKey: adminKeys.roles }); // user counts
    // My own menu follows my own change at once.
    if (user.id === me.id) void queryClient.invalidateQueries({ queryKey: ["me"] });
  };
}

function RoleField({ user, roles, onChange }: { user: AdminUser; roles: AdminRole[]; onChange: (c: Change) => Promise<unknown> }) {
  const save = useSave();
  const options = roles.map((r) => ({ value: r.key, label: r.name }));
  if (!options.some((o) => o.value === user.role.key)) options.push({ value: user.role.key, label: user.role.name });
  return (
    <FormRow label="Role" htmlFor="user-role">
      <PlainSelect
        id="user-role"
        ariaLabel="Role"
        value={user.role.key}
        options={options}
        disabled={save.saving}
        onChange={(roleKey) => void save.run(() => onChange({ roleKey }))}
      />
      <FieldStatus saving={save.saving} saved={save.saved} error={save.error} field="roleKey" />
    </FormRow>
  );
}

function ActiveField({ user, isMe, onChange }: { user: AdminUser; isMe: boolean; onChange: (c: Change) => Promise<unknown> }) {
  const save = useSave();
  return (
    <FormRow
      label="Active"
      htmlFor="user-active"
      hint={user.active ? "Can log in and use the app." : "Deactivated: no permissions at all."}
    >
      <div className="flex h-8 items-center gap-2">
        <Switch
          id="user-active"
          checked={user.active}
          disabled={save.saving}
          onCheckedChange={(active) => void save.run(() => onChange({ active }))}
        />
        <span className="text-sm">{user.active ? "Active" : "Inactive"}</span>
        {isMe && <span className="text-xs text-muted-foreground">(you cannot deactivate yourself)</span>}
      </div>
      <FieldStatus saving={save.saving} saved={save.saved} error={save.error} field="active" />
    </FormRow>
  );
}

type OverrideChoice = "role" | "grant" | "remove";

function PermissionRow({
  user,
  permission,
  fromRole,
  onApply,
}: {
  user: AdminUser;
  permission: { key: string; description: string };
  fromRole: boolean;
  onApply: (user: AdminUser) => void;
}) {
  const save = useSave();
  const override = user.overrides.find((o) => o.permissionKey === permission.key);
  const choice: OverrideChoice = override ? (override.granted ? "grant" : "remove") : "role";
  const effective = user.permissions.includes(permission.key);
  const path = `/admin/users/${encodeURIComponent(user.id)}/overrides/${encodeURIComponent(permission.key)}`;

  function change(next: OverrideChoice) {
    void save.run(async () => {
      const updated =
        next === "role"
          ? await api.delete<AdminUser>(path)
          : await api.put<AdminUser>(path, { granted: next === "grant" });
      onApply(updated);
    });
  }

  return (
    <li className="grid gap-1.5 py-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className={cn("size-2 shrink-0 rounded-full", effective ? "bg-emerald-500" : "bg-muted-foreground/40")}
              aria-hidden
            />
            <span className="text-sm font-medium">{permission.description}</span>
            <span className="sr-only">{effective ? "(on)" : "(off)"}</span>
          </div>
          <p className="pl-4 text-xs text-muted-foreground">
            <code className="font-mono">{permission.key}</code> ·{" "}
            <span className={cn(choice !== "role" && "font-medium text-foreground")}>
              {fromRole ? "from role: on" : "from role: off"}
            </span>
            {choice !== "role" && <span> · changed for this user</span>}
          </p>
        </div>
        <Segmented
          ariaLabel={`${permission.key}: role default, granted or removed`}
          value={choice}
          disabled={save.saving}
          onChange={change}
          className="shrink-0 self-start sm:self-center"
          options={[
            { value: "role", label: "Role default", title: fromRole ? "The role gives it" : "The role does not give it" },
            {
              value: "grant",
              label: "Granted",
              activeClassName: "aria-pressed:bg-emerald-600 aria-pressed:text-white dark:aria-pressed:bg-emerald-600",
            },
            {
              value: "remove",
              label: "Removed",
              activeClassName: "aria-pressed:bg-rose-600 aria-pressed:text-white dark:aria-pressed:bg-rose-600",
            },
          ]}
        />
      </div>
      <div className="pl-4">
        <FieldStatus saving={save.saving} saved={save.saved} error={save.error} field="granted" />
      </div>
    </li>
  );
}

export function UserForm({
  user,
  roles,
  permissions,
}: {
  user: AdminUser;
  roles: AdminRole[];
  permissions: AdminPermissionsResponse["items"];
}) {
  const me = useCurrentUser();
  const applyUser = useApplyUser();
  const { agents, teams } = useAgents();
  const isMe = user.id === me.id;
  const rolePermissions = useMemo(
    () => new Set(roles.find((r) => r.key === user.role.key)?.permissions ?? []),
    [roles, user.role.key],
  );

  const patch = async (change: Change) => {
    applyUser(await api.patch<AdminUser>(`/admin/users/${encodeURIComponent(user.id)}`, change));
  };

  // Permissions grouped by their first part: live_floor, agents, calls, ...
  const groups = useMemo(() => {
    const map = new Map<string, typeof permissions>();
    for (const p of permissions) {
      const group = p.key.split(".")[0] ?? p.key;
      map.set(group, [...(map.get(group) ?? []), p]);
    }
    return [...map.entries()];
  }, [permissions]);

  return (
    <div className="grid gap-6 px-4 pb-6">
      <datalist id="team-suggestions">
        {teams.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <datalist id="agent-suggestions">
        {agents.map((a) => (
          <option key={a.vicidialUser} value={a.vicidialUser}>
            {agentLabel(a)}
          </option>
        ))}
      </datalist>

      <section className="grid gap-4 sm:grid-cols-2">
        <InlineTextField
          id="user-name"
          label="Full name"
          field="fullName"
          value={user.fullName}
          maxLength={100}
          placeholder="Not set"
          onSave={(fullName) => patch({ fullName })}
        />
        <RoleField user={user} roles={roles} onChange={patch} />
        <InlineTextField
          id="user-team"
          label="Team (VICIdial user group)"
          field="team"
          value={user.team}
          list="team-suggestions"
          maxLength={64}
          placeholder="No team"
          hint="Without data.all_teams the user only sees this team."
          onSave={(team) => patch({ team })}
        />
        <InlineTextField
          id="user-vicidial"
          label="VICIdial user"
          field="vicidialUser"
          value={user.vicidialUser}
          list="agent-suggestions"
          maxLength={64}
          placeholder="Not linked"
          hint="Needed for agents.view_own (own stats only)."
          onSave={(vicidialUser) => patch({ vicidialUser })}
        />
        <ActiveField user={user} isMe={isMe} onChange={patch} />
      </section>

      <section className="grid gap-2">
        <div>
          <h3 className="type-section-title">Permissions</h3>
          <p className="text-xs text-muted-foreground">
            Role default = what the role gives. Granted / Removed change it for this user only.
            {!user.active && " This user is inactive, so every permission is off."}
            {isMe && " You cannot remove users.manage from yourself."}
          </p>
        </div>
        {groups.map(([group, items]) => (
          <div key={group} className="rounded-xl border bg-card px-3 shadow-xs">
            <p className="type-label pt-3 capitalize">{group.replaceAll("_", " ")}</p>
            <ul className="divide-y">
              {items.map((p) => (
                <PermissionRow key={p.key} user={user} permission={p} fromRole={rolePermissions.has(p.key)} onApply={applyUser} />
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}

export function UserSheet({
  user,
  roles,
  permissions,
  onClose,
}: {
  user: AdminUser | null;
  roles: AdminRole[];
  permissions: AdminPermissionsResponse["items"];
  onClose: () => void;
}) {
  return (
    <Sheet
      open={user !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent side="right" className="w-full gap-4 overflow-x-hidden overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle className={cn("truncate", !user && "text-muted-foreground")}>{user?.email ?? "User"}</SheetTitle>
          <SheetDescription>
            {user
              ? `Account created ${formatStamp(user.createdAt)}. Changes apply on the user's next request.${
                  user.mustChangePassword ? " Still on the temporary password (must change it at the next login)." : ""
                }`
              : ""}
          </SheetDescription>
        </SheetHeader>
        {/* A new key per user: no field keeps another user's state. */}
        {user && <UserForm key={user.id} user={user} roles={roles} permissions={permissions} />}
      </SheetContent>
    </Sheet>
  );
}
