// Eastern time (the dialer's time) with Pakistan time beside it, ticking every second.
// On a phone the two times stack in two small lines to save room.
import { useNow } from "@/hooks/use-now";
import { easternDay, formatDay, formatTimeEt, formatTimePkt } from "@/lib/time";

export function Clock() {
  const now = useNow(1000);
  return (
    <div
      className="flex flex-col items-end text-xs leading-tight tabular-nums sm:flex-row sm:items-baseline sm:gap-2 sm:text-sm"
      aria-label="Current time"
    >
      <span className="hidden text-muted-foreground xl:inline">{formatDay(easternDay(now))}</span>
      <span className="font-medium whitespace-nowrap">{formatTimeEt(now, true)}</span>
      <span className="text-[11px] whitespace-nowrap text-muted-foreground sm:text-xs">{formatTimePkt(now)}</span>
    </div>
  );
}
