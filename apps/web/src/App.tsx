// The routes of the dashboard. See src/auth/guards.tsx for who may see what, and
// src/lib/nav.ts for the pages and their permissions (one list for menu and routes).
import type { ReactNode } from "react";
import { createBrowserRouter, RouterProvider } from "react-router";
import {
  PendingRoute,
  PublicOnly,
  RequireAccount,
  RequirePermission,
  RequireSession,
  StartRedirect,
} from "@/auth/guards";
import { AppLayout } from "@/components/layout/app-layout";
import { NAV_ITEMS, type PageId } from "@/lib/nav";
import { AdminSettingsPage } from "@/pages/admin-settings/admin-settings-page";
import { AdminStatusesPage } from "@/pages/admin-statuses/admin-statuses-page";
import { AdminUsersPage } from "@/pages/admin-users/admin-users-page";
import { AgentsPage } from "@/pages/agents/agents-page";
import { CallsPage } from "@/pages/calls/calls-page";
import { LiveFloorPage } from "@/pages/live-floor/live-floor-page";
import { LoginPage } from "@/pages/login/login-page";
import { NotFoundPage } from "@/pages/not-found/not-found-page";
import { SyncHealthPage } from "@/pages/sync-health/sync-health-page";

const PAGES: Record<PageId, ReactNode> = {
  "live-floor": <LiveFloorPage />,
  calls: <CallsPage />,
  agents: <AgentsPage />,
  sync: <SyncHealthPage />,
  "admin-users": <AdminUsersPage />,
  "admin-statuses": <AdminStatusesPage />,
  "admin-settings": <AdminSettingsPage />,
};

const router = createBrowserRouter([
  {
    element: <PublicOnly />,
    children: [{ path: "/login", element: <LoginPage /> }],
  },
  {
    element: <RequireSession />,
    children: [
      { path: "/pending", element: <PendingRoute /> },
      {
        element: <RequireAccount />,
        children: [
          {
            element: <AppLayout />,
            children: [
              { path: "/", element: <StartRedirect /> },
              ...NAV_ITEMS.map((item) => ({
                path: item.path,
                element: <RequirePermission anyOf={item.anyOf}>{PAGES[item.id]}</RequirePermission>,
              })),
              { path: "*", element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
