// VICIdial writes times as "YYYY-MM-DD HH:MM:SS" in the server's timezone (US Eastern), with no
// offset. We store everything in UTC, so these helpers convert in both directions.
// Luxon knows the America/New_York rules, including daylight saving time (DST).
import { DateTime } from "luxon";

export const VICIDIAL_TZ = "America/New_York";

const TIME_FORMAT = "yyyy-MM-dd HH:mm:ss";
const DATE_FORMAT = "yyyy-MM-dd";

/** True for VICIdial's "no value" dates such as "0000-00-00" or "0000-00-00 00:00:00". */
export function isZeroVicidialTime(value: string): boolean {
  return value.startsWith("0000-00-00");
}

/**
 * "2026-11-19 10:27:36" (Eastern) -> Date (an exact moment, UTC inside).
 * In the November DST change, 01:00-01:59 happens twice; Luxon then picks the second one (EST).
 * Throws on a malformed string. Zero dates are not accepted here; check isZeroVicidialTime first.
 */
export function fromVicidialTime(value: string): Date {
  const dt = DateTime.fromFormat(value, TIME_FORMAT, { zone: VICIDIAL_TZ });
  if (!dt.isValid) throw new Error(`Invalid VICIdial time: "${value}"`);
  return dt.toJSDate();
}

/** Date -> "2026-11-19 10:27:36" in Eastern time, the format VICIdial expects. */
export function toVicidialTime(date: Date): string {
  return DateTime.fromJSDate(date, { zone: VICIDIAL_TZ }).toFormat(TIME_FORMAT);
}

/** Date -> the Eastern calendar day "2026-11-19". Default: today. */
export function toVicidialDate(date: Date = new Date()): string {
  return DateTime.fromJSDate(date, { zone: VICIDIAL_TZ }).toFormat(DATE_FORMAT);
}

/**
 * The exact moments an Eastern day starts and ends: "2026-11-19" ->
 * { start: 2026-11-19T05:00Z, end: 2026-11-20T05:00Z }. `end` is the start of the next day
 * (use `< end`). A DST day is 23 or 25 hours long; Luxon handles that.
 */
export function vicidialDayRange(day: string): { start: Date; end: Date } {
  const start = DateTime.fromFormat(day, DATE_FORMAT, { zone: VICIDIAL_TZ });
  if (!start.isValid) throw new Error(`Invalid VICIdial day: "${day}"`);
  return { start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate() };
}

/** The Eastern day before `day`: "2026-11-01" -> "2026-10-31". */
export function previousVicidialDate(day: string): string {
  const dt = DateTime.fromFormat(day, DATE_FORMAT, { zone: VICIDIAL_TZ });
  if (!dt.isValid) throw new Error(`Invalid VICIdial day: "${day}"`);
  return dt.minus({ days: 1 }).toFormat(DATE_FORMAT);
}

/** The moment it is `hour`:00 in Eastern time on `day` (e.g. 02:00 for the nightly job). */
export function vicidialTimeOnDay(day: string, hour: number): Date {
  const dt = DateTime.fromFormat(day, DATE_FORMAT, { zone: VICIDIAL_TZ }).set({ hour });
  if (!dt.isValid) throw new Error(`Invalid VICIdial day: "${day}"`);
  return dt.toJSDate();
}

/** True when the string is a real calendar day in "YYYY-MM-DD" form. */
export function isVicidialDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && DateTime.fromFormat(value, DATE_FORMAT).isValid;
}

/** Number of Eastern days from `from` to `to`, both included: same day -> 1, to before from -> 0 or less. */
export function vicidialDayCount(from: string, to: string): number {
  const start = DateTime.fromFormat(from, DATE_FORMAT, { zone: VICIDIAL_TZ });
  const end = DateTime.fromFormat(to, DATE_FORMAT, { zone: VICIDIAL_TZ });
  if (!start.isValid || !end.isValid) throw new Error(`Invalid VICIdial day: "${from}" or "${to}"`);
  return Math.round(end.diff(start, "days").days) + 1;
}

/**
 * The Eastern hour (0-23) of a moment. On the November DST day the hour 01 happens twice;
 * both give 1.
 */
export function vicidialHour(date: Date): number {
  return DateTime.fromJSDate(date, { zone: VICIDIAL_TZ }).hour;
}

/** The reference timezone shown next to Eastern (R20). Pakistan has no DST. */
export const REFERENCE_TZ = "Asia/Karachi";

/** Date -> "2026-11-19 20:27:36" in any IANA timezone (CSV columns in ET and PKT). */
export function formatInZone(date: Date, zone: string): string {
  const dt = DateTime.fromJSDate(date, { zone });
  if (!dt.isValid) throw new Error(`Invalid timezone: "${zone}"`);
  return dt.toFormat(TIME_FORMAT);
}

export type BucketPeriod = "hour" | "day" | "week" | "month";

/**
 * The US Eastern bucket a moment falls in, with its label and its first moment:
 *   hour  "2026-11-25 14:00"   day "2026-11-25"   week "2026-11-23" (Monday)   month "2026-11"
 * Weeks start on Monday (ISO). On the November DST day the hour 01:00 happens twice; both
 * moments get the label "... 01:00" (and the start of the first one).
 */
export function vicidialBucket(date: Date, period: BucketPeriod): { bucket: string; start: Date } {
  const dt = DateTime.fromJSDate(date, { zone: VICIDIAL_TZ });
  switch (period) {
    case "hour": {
      const start = dt.startOf("hour");
      return { bucket: start.toFormat("yyyy-MM-dd HH:00"), start: start.toJSDate() };
    }
    case "day":
      return { bucket: dt.toFormat(DATE_FORMAT), start: dt.startOf("day").toJSDate() };
    case "week": {
      const start = dt.startOf("week");
      return { bucket: start.toFormat(DATE_FORMAT), start: start.toJSDate() };
    }
    case "month": {
      const start = dt.startOf("month");
      return { bucket: start.toFormat("yyyy-MM"), start: start.toJSDate() };
    }
  }
}

/** The bucket of a whole Eastern day ("2026-11-25"), for day, week or month (daily totals). */
export function vicidialDayBucket(day: string, period: Exclude<BucketPeriod, "hour">): { bucket: string; start: Date } {
  const { start } = vicidialDayRange(day);
  return vicidialBucket(start, period);
}
