// Route guards. They decide which screen a visitor sees; the API still checks every request.
//
//   /login            <PublicOnly>      logged in already -> back to the app
//   /pending          <RequireSession>  -> <PendingRoute>   ready account -> the app
//   /change-password  <RequireSession>  -> <ChangePasswordRoute>  only while mustChangePassword
//   everything else   <RequireSession>  -> <RequireAccount> pending or inactive -> /pending,
//                                                           temporary password -> /change-password
//   each page         <RequirePermission anyOf=[...]>       missing -> "You do not have access"
import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { ErrorState, FullPageLoader } from "@/components/page-state";
import { Button } from "@/components/ui/button";
import { firstAllowedPath } from "@/lib/nav";
import { hasAny, type WebPermission } from "@/lib/permissions";
import { NoAccessPage } from "@/pages/no-access/no-access-page";
import { ChangePasswordPage } from "@/pages/change-password/change-password-page";
import { PendingPage } from "@/pages/pending/pending-page";
import { accountScreen, accountState, safeReturnPath, type AccountScreen } from "./account-state";
import { MeContext, useAuth, useCurrentUser } from "./auth-context";
import { useMe } from "./use-me";

type ReturnState = { from?: string } | null;

export function PublicOnly() {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageLoader />;
  if (session) return <Navigate to={safeReturnPath((location.state as ReturnState)?.from)} replace />;
  return <Outlet />;
}

export function RequireSession() {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageLoader />;
  if (!session) {
    const from = location.pathname + location.search;
    return <Navigate to="/login" state={{ from }} replace />;
  }
  return <Outlet />;
}

function MeError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { signOut } = useAuth();
  return (
    <div className="mx-auto flex min-h-svh max-w-md items-center p-6">
      <ErrorState error={error} title="Could not load your account" onRetry={onRetry}>
        <Button variant="ghost" size="sm" onClick={() => void signOut()}>
          Log out
        </Button>
      </ErrorState>
    </div>
  );
}

const SCREEN_PATH: Record<AccountScreen, string> = { app: "/", pending: "/pending", "change-password": "/change-password" };

export function RequireAccount() {
  const me = useMe();
  if (me.isPending) return <FullPageLoader />;
  if (me.isError) return <MeError error={me.error} onRetry={() => void me.refetch()} />;
  const screen = accountScreen(me.data);
  if (screen !== "app") return <Navigate to={SCREEN_PATH[screen]} replace />;
  return (
    <MeContext.Provider value={me.data}>
      <Outlet />
    </MeContext.Provider>
  );
}

/** A page that needs any one of `anyOf`. Without it: the "no access" message, not the page. */
export function RequirePermission({ anyOf, children }: { anyOf: readonly WebPermission[]; children: ReactNode }) {
  const me = useCurrentUser();
  if (!hasAny(me.permissions, anyOf)) return <NoAccessPage />;
  return children;
}

/** "/" opens the first page in the menu this user may see. */
export function StartRedirect() {
  const path = firstAllowedPath(useCurrentUser().permissions);
  if (!path) return <NoAccessPage noPages />;
  return <Navigate to={path} replace />;
}

export function PendingRoute() {
  const me = useMe();
  if (me.isPending) return <FullPageLoader />;
  if (me.isError) return <MeError error={me.error} onRetry={() => void me.refetch()} />;
  const screen = accountScreen(me.data);
  if (screen !== "pending") return <Navigate to={SCREEN_PATH[screen]} replace />;
  const state = accountState(me.data);
  if (state === "ready") return <Navigate to="/" replace />;
  return <PendingPage me={me.data} state={state} checking={me.isFetching} onCheckAgain={() => void me.refetch()} />;
}

/** The "choose a new password" page, only while /api/me says mustChangePassword. */
export function ChangePasswordRoute() {
  const me = useMe();
  if (me.isPending) return <FullPageLoader />;
  if (me.isError) return <MeError error={me.error} onRetry={() => void me.refetch()} />;
  const screen = accountScreen(me.data);
  if (screen !== "change-password") return <Navigate to={SCREEN_PATH[screen]} replace />;
  return <ChangePasswordPage me={me.data} />;
}
