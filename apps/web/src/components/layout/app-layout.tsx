// The frame of every logged-in page: the shadcn sidebar (menu), the top bar (menu button,
// where you are, clock, theme, user) and the sync banner. The page scrolls; the top bar stays.
// The sidebar opens collapsed or open the way the user left it (its own cookie).
import { Outlet } from "react-router";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { sidebarOpenFromCookie } from "@/lib/sidebar-state";
import { Clock } from "./clock";
import { PageTitle } from "./page-title";
import { AppSidebar } from "./sidebar-nav";
import { SyncBanner } from "./sync-banner";
import { ThemeToggle } from "./theme-toggle";
import { UserMenu } from "./user-menu";

export function AppLayout() {
  return (
    <SidebarProvider defaultOpen={sidebarOpenFromCookie(document.cookie)}>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur supports-backdrop-filter:bg-background/80 md:px-4">
          <SidebarTrigger className="-ml-1 size-8" aria-label="Show or hide the menu (Ctrl+B)" />
          <Separator orientation="vertical" className="mx-1 data-vertical:h-4 data-vertical:self-center" />
          <PageTitle />
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            <Clock />
            <ThemeToggle />
            <UserMenu />
          </div>
        </header>
        <SyncBanner />
        <div className="flex-1 px-3 py-4 sm:px-4 md:px-6 md:py-6">
          <div className="mx-auto w-full max-w-[1600px]">
            <Outlet />
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
