// The routes of the dashboard. See src/auth/guards.tsx for who may see what, and
// src/lib/nav.ts for the pages and their permissions (one list for menu and routes).
// Pages with charts load on first visit (React.lazy): the chart library then stays out of the
// first download, so login and the live floor open fast.
import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, RouterProvider } from "react-router";
import {
  ChangePasswordRoute,
  PendingRoute,
  PublicOnly,
  RequireAccount,
  RequirePermission,
  RequireSession,
  StartRedirect,
} from "@/auth/guards";
import { AppLayout } from "@/components/layout/app-layout";
import { Spinner } from "@/components/page-state";
import { AGENT_PAGE_ANY_OF, NAV_ITEMS, type PageId } from "@/lib/nav";
import { AdminSettingsPage } from "@/pages/admin-settings/admin-settings-page";
import { AdminStatusesPage } from "@/pages/admin-statuses/admin-statuses-page";
import { AdminUsersPage } from "@/pages/admin-users/admin-users-page";
import { CallbacksPage } from "@/pages/callbacks/callbacks-page";
import { CallsPage } from "@/pages/calls/calls-page";
import { LiveFloorPage } from "@/pages/live-floor/live-floor-page";
import { LoginPage } from "@/pages/login/login-page";
import { NotFoundPage } from "@/pages/not-found/not-found-page";
import { SyncHealthPage } from "@/pages/sync-health/sync-health-page";
import { TimesheetPage } from "@/pages/timesheet/timesheet-page";

const AgentPage = lazy(() => import("@/pages/agent/agent-page").then((m) => ({ default: m.AgentPage })));
const AgentsPage = lazy(() => import("@/pages/agents/agents-page").then((m) => ({ default: m.AgentsPage })));
const DispositionsPage = lazy(() =>
  import("@/pages/dispositions/dispositions-page").then((m) => ({ default: m.DispositionsPage })),
);
const MetricsPage = lazy(() => import("@/pages/metrics/metrics-page").then((m) => ({ default: m.MetricsPage })));
const PausesPage = lazy(() => import("@/pages/pauses/pauses-page").then((m) => ({ default: m.PausesPage })));
const ResultsPage = lazy(() => import("@/pages/results/results-page").then((m) => ({ default: m.ResultsPage })));

/** A lazy page: a spinner while its code downloads. */
function Lazy({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Spinner />}>{children}</Suspense>;
}

const PAGES: Record<PageId, ReactNode> = {
  "live-floor": <LiveFloorPage />,
  calls: <CallsPage />,
  agents: (
    <Lazy>
      <AgentsPage />
    </Lazy>
  ),
  callbacks: <CallbacksPage />,
  metrics: (
    <Lazy>
      <MetricsPage />
    </Lazy>
  ),
  pauses: (
    <Lazy>
      <PausesPage />
    </Lazy>
  ),
  dispositions: (
    <Lazy>
      <DispositionsPage />
    </Lazy>
  ),
  results: (
    <Lazy>
      <ResultsPage />
    </Lazy>
  ),
  timesheet: <TimesheetPage />,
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
      { path: "/change-password", element: <ChangePasswordRoute /> },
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
              {
                path: "/agents/:user",
                element: (
                  <RequirePermission anyOf={AGENT_PAGE_ANY_OF}>
                    <Lazy>
                      <AgentPage />
                    </Lazy>
                  </RequirePermission>
                ),
              },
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
