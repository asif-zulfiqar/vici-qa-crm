// The hr.shifts setting as rows of a table (one per team, "*" = every team not listed), and
// back. Each row is checked with the same zod schema the API uses (shiftSchema), so most
// mistakes show before saving; the API still checks everything. Pure, tested.
//
// shiftSchema comes from the settings file of @vici/shared, not its index: the index also
// exports the VICIdial client, which must never be part of the browser bundle.
import { shiftSchema, type Shift } from "@vici/shared/src/settings";
import { sentence, type Issue } from "./form-errors";

export const DEFAULT_TEAM = "*";

/** The same rule as the API: "*" or a user group starting with a letter or digit. */
const TEAM_KEY = /^(\*|[A-Za-z0-9][A-Za-z0-9_.-]{0,39})$/;

export type ShiftField = keyof Shift;
export const SHIFT_FIELDS: readonly ShiftField[] = ["startEastern", "lateGraceMinutes", "allowedBreakMinutes", "breakPauseCodes"];

/** One table row; every input is kept as typed text until it is checked. */
export type ShiftRow = {
  /** Stable React key; not saved. */
  id: string;
  team: string;
  startEastern: string;
  lateGraceMinutes: string;
  allowedBreakMinutes: string;
  breakPauseCodes: string;
};

export type RowErrors = Partial<Record<ShiftField | "team" | "row", string>>;

export type ShiftsCheck =
  | { ok: true; value: Record<string, Shift> }
  | { ok: false; rowErrors: Record<string, RowErrors>; tableError: string | null };

/** Rows from the stored value: "*" first, then the teams A-Z. */
export function shiftsToRows(value: Record<string, Shift>): ShiftRow[] {
  const teams = Object.keys(value).sort((a, b) => (a === DEFAULT_TEAM ? -1 : b === DEFAULT_TEAM ? 1 : a.localeCompare(b)));
  return teams.map((team, i) => {
    const shift = value[team]!;
    return {
      id: `row-${i}-${team}`,
      team,
      startEastern: shift.startEastern,
      lateGraceMinutes: String(shift.lateGraceMinutes),
      allowedBreakMinutes: String(shift.allowedBreakMinutes),
      breakPauseCodes: shift.breakPauseCodes.join(", "),
    };
  });
}

/** "BREAK, lunch  BREAK" -> ["BREAK", "lunch"]: split on commas and spaces, no empties, no repeats. */
export function parseCodes(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).filter(Boolean))];
}

/** "" -> undefined (missing), "10" -> 10, "1.5" / "x" -> NaN (wrong). */
function toNumber(text: string): number | undefined {
  const t = text.trim();
  if (t === "") return undefined;
  return /^-?\d+$/.test(t) ? Number(t) : Number.NaN;
}

function checkRow(row: ShiftRow): { shift?: Shift; errors: RowErrors } {
  const errors: RowErrors = {};
  const late = toNumber(row.lateGraceMinutes);
  const allowed = toNumber(row.allowedBreakMinutes);
  if (late === undefined) errors.lateGraceMinutes = "Required";
  else if (Number.isNaN(late)) errors.lateGraceMinutes = "Must be a whole number";
  if (allowed === undefined) errors.allowedBreakMinutes = "Required";
  else if (Number.isNaN(allowed)) errors.allowedBreakMinutes = "Must be a whole number";
  if (row.startEastern.trim() === "") errors.startEastern = "Required";

  const codes = parseCodes(row.breakPauseCodes);
  const result = shiftSchema.safeParse({
    startEastern: row.startEastern.trim(),
    lateGraceMinutes: late,
    allowedBreakMinutes: allowed,
    breakPauseCodes: codes,
  });
  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = issue.path[0];
      if (typeof field === "string" && (SHIFT_FIELDS as readonly string[]).includes(field)) {
        const index = issue.path[1];
        // One bad code in the list: name it ("LUNCH!" is not a pause code).
        const message =
          field === "breakPauseCodes" && typeof index === "number" && codes[index] !== undefined
            ? `"${codes[index]}" ${issue.message}`
            : sentence(issue.message);
        errors[field as ShiftField] ??= message;
      } else {
        errors.row ??= sentence(issue.message);
      }
    }
  }
  return Object.keys(errors).length === 0 && result.success ? { shift: result.data, errors } : { errors };
}

/** Checks every row; on success the value to send to the API. */
export function rowsToShifts(rows: readonly ShiftRow[]): ShiftsCheck {
  const rowErrors: Record<string, RowErrors> = {};
  const value: Record<string, Shift> = {};
  const seen = new Set<string>();
  let tableError: string | null = null;

  for (const row of rows) {
    const team = row.team.trim();
    const { shift, errors } = checkRow(row);
    if (team === "") errors.team = "Enter a team (user group)";
    else if (!TEAM_KEY.test(team)) errors.team = "Letters, digits, _ . - only, starting with a letter or digit";
    else if (seen.has(team)) errors.team = "This team is already in the table";
    seen.add(team);
    if (Object.keys(errors).length > 0) rowErrors[row.id] = errors;
    else if (shift) value[team] = shift;
  }
  if (!seen.has(DEFAULT_TEAM)) tableError = 'The "*" row (every team not listed) is required.';

  if (Object.keys(rowErrors).length > 0 || tableError) return { ok: false, rowErrors, tableError };
  return { ok: true, value };
}

/**
 * Puts the API's 400 issues back on the rows. Paths look like "body.value.<team>.<field>";
 * a team may contain dots, so the longest team that matches wins.
 */
export function issuesToRowErrors(
  issues: readonly Issue[],
  rows: readonly ShiftRow[],
): { rowErrors: Record<string, RowErrors>; tableError: string | null } {
  const rowErrors: Record<string, RowErrors> = {};
  const other: string[] = [];
  const byLength = [...rows].sort((a, b) => b.team.trim().length - a.team.trim().length);

  for (const issue of issues) {
    const rest = issue.path.startsWith("body.value.") ? issue.path.slice("body.value.".length) : null;
    const row = rest === null ? undefined : byLength.find((r) => rest === r.team.trim() || rest.startsWith(`${r.team.trim()}.`));
    if (!row || rest === null) {
      other.push(sentence(issue.message));
      continue;
    }
    const field = rest.slice(row.team.trim().length + 1).split(".")[0] ?? "";
    const errors = (rowErrors[row.id] ??= {});
    if ((SHIFT_FIELDS as readonly string[]).includes(field)) errors[field as ShiftField] ??= sentence(issue.message);
    else errors.row ??= sentence(issue.message);
  }
  return { rowErrors, tableError: other.length > 0 ? other.join(" ") : null };
}

/**
 * Rows from any JSON value (the JSON editor -> back to the table). Missing or odd fields become
 * text the table then marks as wrong; nothing is dropped silently. null when the value is not
 * an object of teams.
 */
export function valueToRows(value: unknown): ShiftRow[] | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const text = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
  const entries = Object.entries(value as Record<string, unknown>);
  const sorted = entries.sort(([a], [b]) => (a === DEFAULT_TEAM ? -1 : b === DEFAULT_TEAM ? 1 : a.localeCompare(b)));
  return sorted.map(([team, raw], i) => {
    const shift = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    const codes = shift.breakPauseCodes;
    return {
      id: `json-${i}-${team}`,
      team,
      startEastern: text(shift.startEastern),
      lateGraceMinutes: text(shift.lateGraceMinutes),
      allowedBreakMinutes: text(shift.allowedBreakMinutes),
      breakPauseCodes: Array.isArray(codes) ? codes.map(text).filter(Boolean).join(", ") : text(codes),
    };
  });
}

/**
 * The table as a JSON value even when some rows are wrong (table -> JSON editor), so nothing
 * typed is lost: whole numbers become numbers, everything else stays text.
 */
export function rowsToLooseValue(rows: readonly ShiftRow[]): Record<string, unknown> {
  const num = (t: string) => (/^\d+$/.test(t.trim()) ? Number(t.trim()) : t);
  return Object.fromEntries(
    rows.map((r) => [
      r.team.trim(),
      {
        startEastern: r.startEastern.trim(),
        lateGraceMinutes: num(r.lateGraceMinutes),
        allowedBreakMinutes: num(r.allowedBreakMinutes),
        breakPauseCodes: parseCodes(r.breakPauseCodes),
      },
    ]),
  );
}

let nextId = 0;
/** A new empty row for a team, with the "*" row's values as a start. */
export function newRow(team: string, from?: ShiftRow): ShiftRow {
  nextId += 1;
  return {
    id: `new-${nextId}`,
    team,
    startEastern: from?.startEastern ?? "09:00",
    lateGraceMinutes: from?.lateGraceMinutes ?? "10",
    allowedBreakMinutes: from?.allowedBreakMinutes ?? "60",
    breakPauseCodes: from?.breakPauseCodes ?? "",
  };
}
