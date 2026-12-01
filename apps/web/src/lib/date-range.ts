// The date-range picker (react-day-picker) works with JavaScript Dates; our filters keep US
// Eastern days as "YYYY-MM-DD" text. A day is shown as local midnight of the same calendar
// date, so "2026-11-25" is the 25th in the calendar wherever the browser is. The picker never
// decides which day "today" is: that stays easternDay(). Pure, tested.
import { isDay } from "./time";

/** "2026-11-25" -> the 25 Nov 2026 local midnight; null for anything else. */
export function dayToDate(day: string): Date | null {
  if (!isDay(day)) return null;
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
}

/** A picked date -> "YYYY-MM-DD" of its calendar date. */
export function dateToDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The button text: "Nov 25, 2026" or "Nov 19 – Nov 25, 2026" (years only when they differ). */
export function formatDayRange(from: string, to: string): string {
  const a = dayToDate(from);
  const b = dayToDate(to);
  if (!a || !b) return `${from} – ${to}`;
  const day = (d: Date, year: boolean) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
  if (from === to) return day(a, true);
  const sameYear = a.getFullYear() === b.getFullYear();
  return `${day(a, !sameYear)} – ${day(b, true)}`;
}

/** The first day clicked while picking a range, or null before the first click. */
export type RangeDraft = { from: string } | null;

/**
 * One click in the range picker. The first click starts a new range (it does not move one end
 * of the old range, which surprises people); the second click finishes it and returns the
 * range to apply. Clicking an earlier day second turns the range around.
 */
export function clickDay(draft: RangeDraft, day: string): { draft: RangeDraft; apply: { from: string; to: string } | null } {
  if (!draft) return { draft: { from: day }, apply: null };
  const apply = draft.from <= day ? { from: draft.from, to: day } : { from: day, to: draft.from };
  return { draft: null, apply };
}
