// Time in status ("38:01"). When the API does not know when the status started
// (`statusStartKnown` false) it shows "38:01+" with a tooltip: at least this long, because
// the worker was not running before. The "+" and the text are also readable by screen readers.
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatStatusTime, UNKNOWN_START_HINT } from "@/lib/live";
import { cn } from "@/lib/utils";

export function StatusTime({
  seconds,
  startKnown,
  className,
  plain = false,
}: {
  seconds: number;
  startKnown: boolean;
  className?: string;
  /** Inside a button or link: no focusable tooltip (no control inside a control), a hover title instead. */
  plain?: boolean;
}) {
  const text = formatStatusTime(seconds, startKnown);
  if (startKnown) return <span className={cn("tabular-nums", className)}>{text}</span>;
  if (plain)
    return (
      <span className={cn("tabular-nums", className)} title={UNKNOWN_START_HINT}>
        {text}
        <span className="sr-only"> ({UNKNOWN_START_HINT})</span>
      </span>
    );
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            aria-label={`${text}: ${UNKNOWN_START_HINT}`}
            className={cn("cursor-help tabular-nums underline decoration-dotted underline-offset-4", className)}
          />
        }
      >
        {text}
      </TooltipTrigger>
      <TooltipContent>{UNKNOWN_START_HINT}</TooltipContent>
    </Tooltip>
  );
}
