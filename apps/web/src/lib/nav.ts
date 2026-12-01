// The pages of the dashboard and the permission each one needs. One list for the sidebar and
// the routes, so a page can never be in the menu without its permission check. Pure, tested.
import { hasAny, type WebPermission } from "./permissions";

export type PageId =
  | "live-floor"
  | "calls"
  | "agents"
  | "callbacks"
  | "metrics"
  | "pauses"
  | "dispositions"
  | "results"
  | "timesheet"
  | "sync"
  | "admin-users"
  | "admin-statuses"
  | "admin-settings";

export type NavItem = {
  id: PageId;
  path: string;
  label: string;
  group: "monitor" | "reports" | "admin";
  /** Any one of these is enough. */
  anyOf: readonly WebPermission[];
};

const AGENT_STATS: readonly WebPermission[] = ["agents.view", "agents.view_own"];

export const NAV_ITEMS: readonly NavItem[] = [
  { id: "live-floor", path: "/live-floor", label: "Live floor", group: "monitor", anyOf: ["live_floor.view"] },
  { id: "calls", path: "/calls", label: "Calls", group: "monitor", anyOf: ["calls.view"] },
  { id: "agents", path: "/agents", label: "Agents", group: "monitor", anyOf: AGENT_STATS },
  { id: "callbacks", path: "/callbacks", label: "Callbacks", group: "monitor", anyOf: ["callbacks.view"] },
  { id: "metrics", path: "/metrics", label: "Agent metrics", group: "reports", anyOf: AGENT_STATS },
  { id: "pauses", path: "/pauses", label: "Pauses", group: "reports", anyOf: AGENT_STATS },
  { id: "dispositions", path: "/dispositions", label: "Dispositions", group: "reports", anyOf: ["calls.view"] },
  { id: "results", path: "/results", label: "Results", group: "reports", anyOf: ["transfers.view"] },
  { id: "timesheet", path: "/timesheet", label: "Time sheet", group: "reports", anyOf: ["agents.view", "hr.view"] },
  { id: "admin-users", path: "/admin/users", label: "Users", group: "admin", anyOf: ["users.manage"] },
  { id: "admin-statuses", path: "/admin/statuses", label: "Statuses", group: "admin", anyOf: ["outcomes.manage"] },
  { id: "admin-settings", path: "/admin/settings", label: "Settings", group: "admin", anyOf: ["settings.manage"] },
  { id: "sync", path: "/sync", label: "Sync health", group: "admin", anyOf: ["sync.view"] },
];

export const NAV_GROUP_LABELS: Record<NavItem["group"], string> = { monitor: "Monitor", reports: "Reports", admin: "Admin" };

/** One agent's page (not in the menu: opened by clicking an agent). Same permission as Agents. */
export const AGENT_PAGE_ANY_OF: readonly WebPermission[] = AGENT_STATS;

/** The menu items this user may open, in menu order. */
export function visibleNav(permissions: readonly string[]): NavItem[] {
  return NAV_ITEMS.filter((item) => hasAny(permissions, item.anyOf));
}

/** Where "/" sends the user: the first page they may open, or null when there is none. */
export function firstAllowedPath(permissions: readonly string[]): string | null {
  return visibleNav(permissions)[0]?.path ?? null;
}

/** The menu item a path belongs to ("/agents/1004" -> Agents), for the menu and the top bar. */
export function activeNavItem(pathname: string): NavItem | null {
  return NAV_ITEMS.find((item) => pathname === item.path || pathname.startsWith(`${item.path}/`)) ?? null;
}

/** Link to one agent's page, optionally on a day ("/agents/1004?day=2026-11-25"). */
export function agentPath(vicidialUser: string, day?: string): string {
  const base = `/agents/${encodeURIComponent(vicidialUser)}`;
  return day ? `${base}?day=${day}` : base;
}
