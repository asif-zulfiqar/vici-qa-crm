// The settings registry: every app setting an admin can change, with its zod schema, default
// value and a one-line description. The api allows only these keys (unknown key -> 404,
// invalid value -> 400) and stores the values in the `settings` table. Code that reads a
// setting uses `settingValue`, so a missing or no longer valid stored value gives the default.
//
// To add a setting: add one entry here. Nothing else changes.
import { z } from "zod";

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** "*" or a VICIdial user group, starting with a letter or digit. (zod drops a "__proto__" key itself; tested.) */
const TEAM_KEY = /^(\*|[A-Za-z0-9][A-Za-z0-9_.-]{0,39})$/;
const PAUSE_CODE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/;
const MAX_TEAMS = 200;

/** The shift rules of one team. */
export const shiftSchema = z.strictObject({
  /** Shift start, US Eastern, 24 hours ("09:00"). */
  startEastern: z.string().regex(HH_MM, "must be HH:MM (24 hours, US Eastern)"),
  /** A first login up to this many minutes after the start is not late. */
  lateGraceMinutes: z.int().min(0).max(120),
  /** Break time allowed per day. */
  allowedBreakMinutes: z.int().min(0).max(480),
  /** Pause codes that count as a break (BREAK, LUNCH, ...). */
  breakPauseCodes: z.array(z.string().regex(PAUSE_CODE, "is not a pause code")).max(50),
});

export type Shift = z.output<typeof shiftSchema>;

const shiftsSchema = z
  .record(z.string().regex(TEAM_KEY, 'must be "*" or a team (user group)'), shiftSchema)
  .refine((shifts) => Object.hasOwn(shifts, "*"), {
    message: 'must have a "*" entry: the shift of every team not listed',
  })
  .refine((shifts) => Object.keys(shifts).length <= MAX_TEAMS, { message: `at most ${MAX_TEAMS} teams` });

type SettingDefinition<S extends z.ZodType> = { description: string; schema: S; defaultValue: z.output<S> };

const define = <S extends z.ZodType>(definition: SettingDefinition<S>) => definition;

export const SETTINGS = {
  "hr.shifts": define({
    description:
      'Shift start (US Eastern), late grace, allowed break minutes and break pause codes per team. "*" is used for every team not listed.',
    schema: shiftsSchema,
    defaultValue: {
      "*": { startEastern: "09:00", lateGraceMinutes: 10, allowedBreakMinutes: 60, breakPauseCodes: [] },
    },
  }),
  "qa.min_call_length_sec": define({
    description: "QA only checks recordings at least this many seconds long.",
    schema: z.int().min(0).max(3600),
    defaultValue: 60,
  }),
  // Task 05: live alerts (GET /api/alerts/live).
  "alerts.pause_max_minutes": define({
    description: "Live alert when an agent is paused (any pause code) longer than this many minutes.",
    schema: z.int().min(1).max(240),
    defaultValue: 15,
  }),
  "alerts.wait_max_minutes": define({
    description: "Live alert when an agent is waiting for a call (READY) longer than this many minutes.",
    schema: z.int().min(1).max(240),
    defaultValue: 10,
  }),
  "alerts.dispo_max_minutes": define({
    description: "Live alert when an agent stays in DISPO (choosing the call's result) longer than this many minutes.",
    schema: z.int().min(1).max(60),
    defaultValue: 2,
  }),
};

export type SettingKey = keyof typeof SETTINGS;

export type SettingValues = { [K in SettingKey]: z.output<(typeof SETTINGS)[K]["schema"]> };

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

export const isSettingKey = (key: string): key is SettingKey => Object.hasOwn(SETTINGS, key);

/** Checks a new value for a key. */
export function parseSetting<K extends SettingKey>(
  key: K,
  value: unknown,
): { success: true; value: SettingValues[K] } | { success: false; error: z.ZodError } {
  const schema: z.ZodType = SETTINGS[key].schema;
  const result = schema.safeParse(value);
  // The schema of `key` gives exactly SettingValues[K]; TypeScript cannot follow that through K.
  return result.success
    ? { success: true, value: result.data as SettingValues[K] }
    : { success: false, error: result.error };
}

/**
 * The value to use: the stored one, or the default when nothing is stored (`undefined`) or the
 * stored value no longer fits the schema (`storedIsInvalid`, worth a log line).
 */
export function settingValue<K extends SettingKey>(
  key: K,
  stored: unknown,
): { value: SettingValues[K]; isDefault: boolean; storedIsInvalid: boolean } {
  const fallback = () => structuredClone(SETTINGS[key].defaultValue) as SettingValues[K];
  if (stored === undefined) return { value: fallback(), isDefault: true, storedIsInvalid: false };
  const parsed = parseSetting(key, stored);
  return parsed.success
    ? { value: parsed.value, isDefault: false, storedIsInvalid: false }
    : { value: fallback(), isDefault: true, storedIsInvalid: true };
}

/** The shift of one team: its own entry, else "*". */
export function shiftForTeam(shifts: SettingValues["hr.shifts"], team: string | null): Shift {
  return team !== null && team !== "*" && Object.hasOwn(shifts, team) ? shifts[team]! : shifts["*"]!;
}
