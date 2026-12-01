// The menu: only the pages this user may open (see src/lib/nav.ts), in the shadcn Sidebar.
// On a laptop it collapses to icons (button in the top bar, or Ctrl+B / Cmd+B) and keeps that
// state; on a phone it slides in as a sheet and closes after a click.
import { NavLink, useLocation } from "react-router";
import {
  Activity,
  CalendarClock,
  ChartColumn,
  ChartPie,
  ClipboardList,
  Coffee,
  PhoneCall,
  RefreshCw,
  Settings,
  Tags,
  Trophy,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useCurrentUser } from "@/auth/auth-context";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { activeNavItem, NAV_GROUP_LABELS, visibleNav, type NavItem, type PageId } from "@/lib/nav";

const ICONS: Record<PageId, LucideIcon> = {
  "live-floor": Activity,
  calls: PhoneCall,
  agents: Users,
  callbacks: CalendarClock,
  metrics: ChartColumn,
  pauses: Coffee,
  dispositions: ChartPie,
  results: Trophy,
  timesheet: ClipboardList,
  sync: RefreshCw,
  "admin-users": UserCog,
  "admin-statuses": Tags,
  "admin-settings": Settings,
};

const GROUPS: NavItem["group"][] = ["monitor", "reports", "admin"];

function Brand() {
  return (
    <div className="flex h-10 items-center gap-2.5 overflow-hidden px-1">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <PhoneCall className="size-4" aria-hidden />
      </div>
      <div className="min-w-0 leading-tight group-data-[collapsible=icon]:hidden">
        <p className="truncate text-sm font-semibold">Leaps Dev</p>
        <p className="truncate text-xs text-muted-foreground">Dashboard</p>
      </div>
    </div>
  );
}

export function AppSidebar() {
  const items = visibleNav(useCurrentUser().permissions);
  const { pathname } = useLocation();
  const active = activeNavItem(pathname)?.id;
  const { isMobile, setOpenMobile } = useSidebar();

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <Brand />
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Main">
          {GROUPS.map((group) => {
            const groupItems = items.filter((item) => item.group === group);
            if (groupItems.length === 0) return null;
            return (
              <SidebarGroup key={group}>
                <SidebarGroupLabel>{NAV_GROUP_LABELS[group]}</SidebarGroupLabel>
                <SidebarMenu>
                  {groupItems.map((item) => {
                    const Icon = ICONS[item.id];
                    return (
                      <SidebarMenuItem key={item.id}>
                        <SidebarMenuButton
                          isActive={item.id === active}
                          tooltip={item.label}
                          render={
                            <NavLink
                              to={item.path}
                              onClick={() => {
                                if (isMobile) setOpenMobile(false);
                              }}
                            />
                          }
                        >
                          <Icon aria-hidden />
                          <span>{item.label}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroup>
            );
          })}
        </nav>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}
