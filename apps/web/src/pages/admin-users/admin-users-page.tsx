// Admin: users (R21). The list of every account; a row opens the user in a drawer
// (`?user=<id>` in the URL). New logins arrive as "Waiting for approval" (role pending).
import { useMemo, useState } from "react";
import type { AdminUser } from "@vici/shared";
import { Search } from "lucide-react";
import { FlagBadge } from "@/components/badges";
import { DataTable } from "@/components/data-table";
import { ExportButtons } from "@/components/export-buttons";
import { FilterItem } from "@/components/filter-bar";
import { OptionSelect } from "@/components/option-select";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/page-state";
import { Input } from "@/components/ui/input";
import { useAdminPermissions, useAdminRoles, useAdminUsers } from "@/hooks/use-admin";
import { agentLabel, useAgents } from "@/hooks/use-agents";
import { useFilters } from "@/hooks/use-filters";
import { PENDING_ROLE_KEY } from "@/auth/account-state";
import type { Column } from "@/lib/columns";
import { formatDateEt, formatStamp } from "@/lib/time";
import { choiceParam } from "@/lib/url-params";
import { AddUserDialog } from "./add-user-dialog";
import { UserSheet } from "./user-sheet";

const columns: Column<AdminUser>[] = [
  {
    id: "user",
    header: "User",
    cell: (u) => (
      <div className="leading-tight">
        <div className="flex items-center gap-2">
          <span className="font-medium">{u.fullName ?? u.email}</span>
          {u.mustChangePassword && (
            <FlagBadge tone="paused" title="Still on the temporary password from an admin">
              temporary password
            </FlagBadge>
          )}
        </div>
        {u.fullName && <div className="text-xs text-muted-foreground">{u.email}</div>}
      </div>
    ),
    exportValue: (u) => u.email,
  },
  { id: "name", header: "Name", exportOnly: true, cell: () => null, exportValue: (u) => u.fullName },
  {
    id: "role",
    header: "Role",
    cell: (u) =>
      u.role.key === PENDING_ROLE_KEY ? (
        <FlagBadge tone="paused">{u.role.name}</FlagBadge>
      ) : (
        u.role.name
      ),
    exportValue: (u) => u.role.name,
  },
  { id: "team", header: "Team", cell: (u) => u.team ?? "—", exportValue: (u) => u.team },
  { id: "vicidial", header: "VICIdial user", cell: (u) => u.vicidialUser ?? "—", exportValue: (u) => u.vicidialUser },
  {
    id: "active",
    header: "Active",
    cell: (u) => (u.active ? "yes" : <FlagBadge tone="dead">inactive</FlagBadge>),
    exportValue: (u) => (u.active ? "yes" : "no"),
  },
  {
    id: "overrides",
    header: "Overrides",
    cell: (u) => {
      const granted = u.overrides.filter((o) => o.granted).length;
      const removed = u.overrides.length - granted;
      if (u.overrides.length === 0) return <span className="text-muted-foreground">—</span>;
      return (
        <span className="tabular-nums" title={u.overrides.map((o) => `${o.granted ? "+" : "−"} ${o.permissionKey}`).join("\n")}>
          {granted > 0 && `+${granted}`} {removed > 0 && `−${removed}`}
        </span>
      );
    },
    exportValue: (u) => u.overrides.map((o) => `${o.granted ? "+" : "-"}${o.permissionKey}`).join(" "),
  },
  {
    id: "permissions",
    header: "Permissions",
    align: "right",
    cell: (u) => u.permissions.length,
    exportValue: (u) => u.permissions.length,
  },
  {
    id: "created",
    header: "Created",
    cell: (u) => formatDateEt(u.createdAt, true),
    exportValue: (u) => formatStamp(u.createdAt),
  },
];

export function AdminUsersPage() {
  const users = useAdminUsers();
  const roles = useAdminRoles();
  const permissions = useAdminPermissions();
  const { params, setPageParams } = useFilters();
  const [search, setSearch] = useState("");
  const { agents, teams } = useAgents();

  const roleKeys = (roles.data?.items ?? []).map((r) => r.key);
  const roleFilter = choiceParam(params, "role", roleKeys);
  const openId = params.get("user");

  const all = useMemo(() => users.data?.items ?? [], [users.data]);
  const pendingCount = all.filter((u) => u.role.key === PENDING_ROLE_KEY).length;
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter(
      (u) =>
        (!roleFilter || u.role.key === roleFilter) &&
        (!q || u.email.toLowerCase().includes(q) || (u.fullName ?? "").toLowerCase().includes(q)),
    );
  }, [all, roleFilter, search]);

  const open = openId ? (all.find((u) => u.id === openId) ?? null) : null;
  const error = users.error ?? roles.error ?? permissions.error;
  const roleName = roles.data?.items.find((r) => r.key === roleFilter)?.name;

  return (
    <div>
      <PageHeader
        title="Users"
        description={
          pendingCount > 0
            ? `${pendingCount} user${pendingCount === 1 ? " is" : "s are"} waiting for approval. Give them a role to let them in.`
            : "Roles and per-user permissions. A change applies on the user's next request."
        }
        actions={
          <>
            {roles.data && (
              <AddUserDialog
                roles={roles.data.items}
                teams={teams}
                agents={agents.map((a) => ({ value: a.vicidialUser, label: agentLabel(a) }))}
                onOpenUser={(id) => setPageParams({ user: id }, { keepPage: true })}
              />
            )}
            <ExportButtons
              title="Users"
              fileBase="users"
              columns={columns}
              rows={users.data ? rows : undefined}
              subtitle={[roleName ? `Role ${roleName}` : "All roles", search.trim() ? `Search "${search.trim()}"` : null]
                .filter(Boolean)
                .join(" · ")}
            />
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3 shadow-xs">
        <FilterItem label="Search">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2 left-2 size-4 text-muted-foreground" aria-hidden />
            <Input
              aria-label="Search by email or name"
              placeholder="Email or name"
              className="w-full pl-8 sm:w-64"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </FilterItem>
        <FilterItem label="Role">
          <OptionSelect
            ariaLabel="Role"
            allLabel="All roles"
            value={roleFilter}
            onChange={(role) => setPageParams({ role })}
            options={(roles.data?.items ?? []).map((r) => ({ value: r.key, label: `${r.name} (${r.userCount})` }))}
          />
        </FilterItem>
      </div>

      {error ? (
        <ErrorState
          error={error}
          title="Could not load users"
          onRetry={() => {
            void users.refetch();
            void roles.refetch();
            void permissions.refetch();
          }}
        />
      ) : (
        <DataTable
          columns={columns}
          rows={users.data ? rows : undefined}
          rowKey={(u) => u.id}
          isLoading={users.isPending || roles.isPending || permissions.isPending}
          empty={all.length === 0 ? "No users yet." : "No user matches."}
          onRowClick={(u) => setPageParams({ user: u.id }, { keepPage: true })}
          isSelected={(u) => u.id === openId}
          caption="Users"
        />
      )}

      <UserSheet
        user={roles.data && permissions.data ? open : null}
        roles={roles.data?.items ?? []}
        permissions={permissions.data?.items ?? []}
        onClose={() => setPageParams({ user: null }, { keepPage: true })}
      />
    </div>
  );
}
