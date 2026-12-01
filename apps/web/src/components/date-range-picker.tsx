// The date range of the filter bar: a button with the range, opening a calendar (shadcn
// Calendar in a Popover) with quick ranges beside it. Days are US Eastern days; days after
// today (Eastern) cannot be picked. First click starts a new range, second click ends it
// (clicking the same day twice picks one day). Closing after one click picks that one day.
import { useState } from "react";
import { CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useIsMobile } from "@/hooks/use-mobile";
import { clickDay, dateToDay, dayToDate, formatDayRange, type RangeDraft } from "@/lib/date-range";
import { RANGE_PRESETS } from "@/lib/filters";
import { cn } from "@/lib/utils";

export function DateRangePicker({
  from,
  to,
  today,
  onChange,
  className,
}: {
  from: string;
  to: string;
  /** Today in US Eastern ("YYYY-MM-DD"): the last day that can be picked. */
  today: string;
  onChange: (range: { from: string; to: string }) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<RangeDraft>(null);
  const twoMonths = !useIsMobile();

  const todayDate = dayToDate(today) ?? undefined;
  const fromDate = dayToDate(draft?.from ?? from) ?? undefined;
  const toDate = draft ? undefined : (dayToDate(to) ?? undefined);
  // Two months: the range's end month on the right.
  const shownMonth = (() => {
    const end = dayToDate(to) ?? todayDate ?? new Date();
    return twoMonths ? new Date(end.getFullYear(), end.getMonth() - 1, 1) : new Date(end.getFullYear(), end.getMonth(), 1);
  })();

  function finish(range: { from: string; to: string }) {
    setDraft(null);
    setOpen(false);
    onChange(range);
  }

  function onOpenChange(next: boolean) {
    // Closed after the first click: that one day.
    if (!next && draft) {
      finish({ from: draft.from, to: draft.from });
      return;
    }
    setDraft(null);
    setOpen(next);
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            className={cn("justify-start font-normal tabular-nums", className)}
            aria-label={`Dates (US Eastern): ${formatDayRange(from, to)}`}
          />
        }
      >
        <CalendarRange className="text-muted-foreground" aria-hidden />
        <span className="truncate">{formatDayRange(from, to)}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto max-w-[calc(100vw-1rem)] p-0">
        <div className="flex flex-col sm:flex-row">
          <ul
            aria-label="Quick ranges"
            className="flex gap-1 overflow-x-auto border-b p-2 sm:w-36 sm:flex-col sm:overflow-visible sm:border-r sm:border-b-0"
          >
            {RANGE_PRESETS.map((preset) => {
              const range = preset.range(today);
              const active = !draft && range.from === from && range.to === to;
              return (
                <li key={preset.id} className="shrink-0">
                  <Button
                    variant={active ? "secondary" : "ghost"}
                    size="sm"
                    className="w-full justify-start"
                    onClick={() => finish(range)}
                  >
                    {preset.label}
                  </Button>
                </li>
              );
            })}
          </ul>
          <div className="grid gap-1 p-2">
            <Calendar
              mode="range"
              numberOfMonths={twoMonths ? 2 : 1}
              defaultMonth={shownMonth}
              endMonth={todayDate}
              disabled={todayDate ? { after: todayDate } : undefined}
              selected={fromDate ? { from: fromDate, to: toDate } : undefined}
              onSelect={(_range, clicked) => {
                const step = clickDay(draft, dateToDay(clicked));
                if (step.apply) finish(step.apply);
                else setDraft(step.draft);
              }}
            />
            <p className="px-2 pb-1 text-xs text-muted-foreground" aria-live="polite">
              {draft ? "Now click the last day (or the same day for one day)." : "Click the first day, then the last day. US Eastern days."}
            </p>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
