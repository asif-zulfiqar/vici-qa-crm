// Loading, empty and error states, the same on every page.
import type { ReactNode } from "react";
import { CircleAlert, Inbox, LoaderCircle, RotateCcw, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorMessage, isMissingRoute } from "@/lib/api";
import { cn } from "@/lib/utils";

export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle className="size-4 animate-spin" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

/** Centered on the whole screen: used before the app layout exists (login check). */
export function FullPageLoader() {
  return (
    <div className="flex min-h-svh items-center justify-center">
      <Spinner />
    </div>
  );
}

export function ErrorState({
  error,
  title = "Could not load this",
  onRetry,
  children,
  className,
}: {
  error: unknown;
  title?: string;
  onRetry?: () => void;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm dark:border-destructive/40 dark:bg-destructive/10",
        className,
      )}
    >
      <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <CircleAlert className="size-4" aria-hidden />
      </div>
      <div className="grid min-w-0 gap-1">
        <p className="font-medium text-foreground">{title}</p>
        <p className="break-words text-muted-foreground">{errorMessage(error)}</p>
        {isMissingRoute(error) && (
          <p className="text-muted-foreground">The server does not have this data yet. It appears here once the API route is live.</p>
        )}
        {(onRetry || children) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {onRetry && (
              <Button variant="outline" size="sm" onClick={onRetry}>
                <RotateCcw aria-hidden />
                Try again
              </Button>
            )}
            {children}
          </div>
        )}
      </div>
    </div>
  );
}

export function EmptyState({
  children,
  icon: Icon = Inbox,
  className,
}: {
  children: ReactNode;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground",
        className,
      )}
    >
      <div className="flex size-9 items-center justify-center rounded-full bg-muted">
        <Icon className="size-4" aria-hidden />
      </div>
      <div className="max-w-md">{children}</div>
    </div>
  );
}
