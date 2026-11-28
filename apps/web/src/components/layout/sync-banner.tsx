// A warning on every page when the sync needs attention (a job failed or is late, or our call
// counts do not match VICIdial's), so nobody trusts old numbers. Only for users with
// `sync.view` (the route needs it too). See bannerState for who decides.
import { Link } from "react-router";
import { TriangleAlert } from "lucide-react";
import { useCan } from "@/hooks/use-can";
import { useSyncHealth } from "@/hooks/use-sync-health";
import { bannerState } from "@/lib/sync";

export function SyncBanner() {
  const canView = useCan("sync.view");
  const health = useSyncHealth(canView);
  if (!canView || !health.data) return null;

  const { show, reasons } = bannerState(health.data);
  if (!show) return null;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 md:px-6 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <TriangleAlert className="size-4 shrink-0" aria-hidden />
      <span>
        Some data may be out of date. Sync problem: <span className="font-medium">{reasons}</span>
      </span>
      <Link to="/sync" className="font-medium underline underline-offset-4">
        Open sync health
      </Link>
    </div>
  );
}
