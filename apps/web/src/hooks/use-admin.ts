// Admin data (users, roles, permissions, outcome categories, statuses, settings) through
// TanStack Query. One place for the keys, so a change can refresh exactly what it touched.
import { useQuery } from "@tanstack/react-query";
import type {
  AdminOutcomeCategoriesResponse,
  AdminPermissionsResponse,
  AdminRolesResponse,
  AdminSettingsResponse,
  AdminStatusesResponse,
  AdminUsersResponse,
} from "@vici/shared";
import { api } from "@/lib/api";

export const adminKeys = {
  users: ["admin", "users"],
  roles: ["admin", "roles"],
  permissions: ["admin", "permissions"],
  categories: ["admin", "categories"],
  statuses: ["admin", "statuses"],
  settings: ["admin", "settings"],
} as const;

const get =
  <T>(path: string) =>
  ({ signal }: { signal: AbortSignal }) =>
    api.get<T>(path, { signal });

export const useAdminUsers = (enabled = true) =>
  useQuery({ queryKey: adminKeys.users, queryFn: get<AdminUsersResponse>("/admin/users"), enabled });

export const useAdminRoles = (enabled = true) =>
  useQuery({ queryKey: adminKeys.roles, queryFn: get<AdminRolesResponse>("/admin/roles"), enabled });

export const useAdminPermissions = (enabled = true) =>
  useQuery({
    queryKey: adminKeys.permissions,
    queryFn: get<AdminPermissionsResponse>("/admin/permissions"),
    enabled,
    staleTime: 10 * 60_000,
  });

export const useOutcomeCategories = () =>
  useQuery({ queryKey: adminKeys.categories, queryFn: get<AdminOutcomeCategoriesResponse>("/admin/outcome-categories") });

export const useAdminStatuses = () =>
  useQuery({ queryKey: adminKeys.statuses, queryFn: get<AdminStatusesResponse>("/admin/statuses") });

export const useAdminSettings = () =>
  useQuery({ queryKey: adminKeys.settings, queryFn: get<AdminSettingsResponse>("/admin/settings") });
