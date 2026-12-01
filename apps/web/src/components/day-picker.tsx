// One US Eastern day: a button with the day, opening a calendar (shadcn Calendar in a
// Popover). Days after today (Eastern) cannot be picked.
import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { dateToDay, dayToDate, formatDayRange } from "@/lib/date-range";
import { cn } from "@/lib/utils";

export function DayPicker({
  day,
  today,
  onChange,
  className,
}: {
  day: string;
  today: string;
  onChange: (day: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = dayToDate(day) ?? undefined;
  const todayDate = dayToDate(today) ?? undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            className={cn("justify-start font-normal tabular-nums", className)}
            aria-label={`Day (US Eastern): ${formatDayRange(day, day)}`}
          />
        }
      >
        <CalendarDays className="text-muted-foreground" aria-hidden />
        {formatDayRange(day, day)}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto p-2">
        <Calendar
          mode="single"
          required
          selected={selected}
          defaultMonth={selected}
          endMonth={todayDate}
          disabled={todayDate ? { after: todayDate } : undefined}
          onSelect={(date) => {
            if (!date) return;
            setOpen(false);
            onChange(dateToDay(date));
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
