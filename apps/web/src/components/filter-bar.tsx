// The global filter bar. Each page passes the fields it uses; values live in the URL
// (see src/lib/filters.ts). Page-specific filters (status, min length, ...) go in `children`.
// On a laptop the filters sit in one card and wrap; on a phone they fold into a "Filters"
// button (with the number of changed filters) that opens a sheet. A bar with a single field
// (e.g. Team on the live floor) stays open on phones too.
import { useState, type ReactNode } from "react";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { agentLabel, useAgents } from "@/hooks/use-agents";
import { useFilters } from "@/hooks/use-filters";
import { formatDayRange } from "@/lib/date-range";
import { activeFilterCount, isFiltered, PERIODS, rangeError, resetPatch, type FilterField, type Period } from "@/lib/filters";
import { metricsRangeError } from "@/lib/metrics";
import { cn } from "@/lib/utils";
import { DateRangePicker } from "./date-range-picker";
import { OptionCombobox } from "./option-combobox";
import { OptionSelect } from "./option-select";
import { Segmented } from "./segmented";

export function FilterItem({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid min-w-0 gap-1.5", className)}>
      <span className="type-label">{label}</span>
      {children}
    </div>
  );
}

/** A text filter that applies on Enter or when the field loses focus, not on every key. */
export function CommitInput({
  value,
  onCommit,
  placeholder,
  ariaLabel,
  className,
  type = "text",
}: {
  value: string;
  onCommit: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
  type?: "text" | "number";
}) {
  return (
    <Input
      // A new `key` resets the field when the URL value changes from outside (e.g. Reset).
      key={value}
      type={type}
      defaultValue={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={cn("w-32", className)}
      min={type === "number" ? 0 : undefined}
      onBlur={(e) => {
        if (e.currentTarget.value.trim() !== value) onCommit(e.currentTarget.value.trim());
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") onCommit(e.currentTarget.value.trim());
      }}
    />
  );
}

const PERIOD_OPTIONS = PERIODS.map((p) => ({ value: p, label: p[0]!.toUpperCase() + p.slice(1) }));

export function FilterBar({
  fields,
  extraKeys = [],
  children,
}: {
  fields: readonly FilterField[];
  /** URL keys of the page's own filters in `children`: Reset clears them too. */
  extraKeys?: readonly string[];
  children?: ReactNode;
}) {
  const { filters, setFilters, setPageParams, params, today } = useFilters();
  const { allowed: agentListAllowed, agents, teams } = useAgents();
  const [sheetOpen, setSheetOpen] = useState(false);
  const has = (field: FilterField) => fields.includes(field);
  // With a period, the hour period has its own (shorter) limit.
  const error = has("dates") ? (has("period") ? metricsRangeError(filters) : rangeError(filters)) : null;
  const extraActive = extraKeys.filter((key) => params.has(key)).length;
  const changed = activeFilterCount(filters, today, fields) + extraActive;
  const canReset = isFiltered(filters, today) || extraActive > 0;
  const single = fields.length + (children ? 1 : 0) <= 1;

  function reset() {
    // null removes a key: no dates = today, no period = per day (see parseFilters).
    const globalKeys = Object.keys(resetPatch());
    setPageParams(Object.fromEntries([...globalKeys, ...extraKeys].map((key) => [key, null])));
  }

  /** The fields; `stacked` = one under the other at full width (the phone sheet). */
  const controls = (stacked: boolean) => {
    const wide = stacked ? "w-full" : undefined;
    return (
      <>
        {has("dates") && (
          <FilterItem label="Dates (ET)">
            <DateRangePicker
              from={filters.from}
              to={filters.to}
              today={today}
              onChange={(range) => setFilters(range)}
              className={stacked ? "w-full" : "w-60"}
            />
          </FilterItem>
        )}

        {has("period") && (
          <FilterItem label="Period">
            <Segmented
              ariaLabel="Period"
              size="default"
              value={filters.period}
              options={PERIOD_OPTIONS}
              onChange={(period: Period) => setFilters({ period })}
            />
          </FilterItem>
        )}

        {has("agent") && (
          <FilterItem label="Agent">
            {agentListAllowed ? (
              <OptionCombobox
                ariaLabel="Agent"
                allLabel="All agents"
                value={filters.agent}
                onChange={(agent) => setFilters({ agent })}
                options={agents.map((a) => ({ value: a.vicidialUser, label: agentLabel(a) }))}
                className={wide}
              />
            ) : (
              <CommitInput
                ariaLabel="Agent"
                placeholder="Agent id"
                value={filters.agent}
                onCommit={(agent) => setFilters({ agent })}
                className={wide}
              />
            )}
          </FilterItem>
        )}

        {has("team") && (
          <FilterItem label="Team">
            {agentListAllowed ? (
              <OptionSelect
                ariaLabel="Team"
                allLabel="All teams"
                value={filters.team}
                onChange={(team) => setFilters({ team })}
                options={teams.map((t) => ({ value: t, label: t }))}
                className={wide}
              />
            ) : (
              <CommitInput
                ariaLabel="Team"
                placeholder="User group"
                value={filters.team}
                onCommit={(team) => setFilters({ team })}
                className={wide}
              />
            )}
          </FilterItem>
        )}

        {has("campaign") && (
          <FilterItem label="Campaign">
            <CommitInput
              ariaLabel="Campaign"
              placeholder="e.g. MAIN"
              value={filters.campaign}
              onCommit={(campaign) => setFilters({ campaign })}
              className={wide}
            />
          </FilterItem>
        )}
      </>
    );
  };

  const resetButton = canReset && (
    <Button variant="ghost" onClick={reset}>
      <RotateCcw aria-hidden />
      Reset
    </Button>
  );

  // On a phone: what is filtered, in one short line next to the button.
  const summary = [
    has("dates") ? formatDayRange(filters.from, filters.to) : null,
    has("period") && filters.period !== "day" ? `per ${filters.period}` : null,
    has("agent") && filters.agent ? `agent ${filters.agent}` : null,
    has("team") && filters.team ? `team ${filters.team}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="mb-4 grid gap-2">
      <div
        className={cn(
          "flex-wrap items-end gap-3 rounded-xl border bg-card p-3 shadow-xs",
          single ? "flex max-md:*:flex-1" : "hidden md:flex",
        )}
      >
        {controls(false)}
        {children}
        {resetButton}
      </div>

      {!single && (
        <div className="flex min-w-0 items-center gap-2 md:hidden">
          <Button variant="outline" onClick={() => setSheetOpen(true)} aria-haspopup="dialog">
            <SlidersHorizontal aria-hidden />
            Filters
            {changed > 0 && (
              <Badge variant="secondary" className="ml-0.5 h-5 min-w-5 px-1.5 tabular-nums">
                {changed}
              </Badge>
            )}
          </Button>
          {summary && <span className="min-w-0 truncate text-sm text-muted-foreground">{summary}</span>}
          <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
            <SheetContent side="bottom" className="max-h-[85svh] gap-0 overflow-y-auto rounded-t-xl">
              <SheetHeader>
                <SheetTitle>Filters</SheetTitle>
                <SheetDescription>Changes apply at once.</SheetDescription>
              </SheetHeader>
              <div className="grid gap-4 px-4 pb-2 [&_[data-slot=select-trigger]]:w-full [&_input]:w-full">
                {controls(true)}
                {children}
              </div>
              <SheetFooter className="flex-row justify-between">
                {resetButton || <span />}
                <Button onClick={() => setSheetOpen(false)}>Done</Button>
              </SheetFooter>
            </SheetContent>
          </Sheet>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
