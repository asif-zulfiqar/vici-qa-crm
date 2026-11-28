// Colours of agent statuses and outcome categories, the same on every page. Pure, tested.

export type StatusTone = "waiting" | "incall" | "paused" | "dispo" | "dead" | "other";

/** The same groups as the API's floor summary: INCALL/QUEUE in a call, READY/CLOSER waiting. */
export function statusTone(status: string | null | undefined): StatusTone {
  switch ((status ?? "").toUpperCase()) {
    case "READY":
    case "CLOSER":
      return "waiting";
    case "INCALL":
    case "QUEUE":
      return "incall";
    case "PAUSED":
      return "paused";
    case "DISPO":
      return "dispo";
    case "DEAD":
      return "dead";
    default:
      return "other";
  }
}

/** Badge classes per tone (light and dark). Full class names, so Tailwind finds them. */
export const TONE_BADGE: Record<StatusTone, string> = {
  waiting: "bg-sky-50 text-sky-800 ring-sky-600/25 dark:bg-sky-950/50 dark:text-sky-200 dark:ring-sky-400/30",
  incall:
    "bg-emerald-50 text-emerald-800 ring-emerald-600/25 dark:bg-emerald-950/50 dark:text-emerald-200 dark:ring-emerald-400/30",
  paused: "bg-amber-50 text-amber-900 ring-amber-600/30 dark:bg-amber-950/50 dark:text-amber-200 dark:ring-amber-400/30",
  dispo:
    "bg-violet-50 text-violet-800 ring-violet-600/25 dark:bg-violet-950/50 dark:text-violet-200 dark:ring-violet-400/30",
  dead: "bg-rose-50 text-rose-800 ring-rose-600/25 dark:bg-rose-950/50 dark:text-rose-200 dark:ring-rose-400/30",
  other: "bg-zinc-100 text-zinc-700 ring-zinc-500/25 dark:bg-zinc-800/60 dark:text-zinc-300 dark:ring-zinc-400/30",
};

/** Accent text colour per tone, for the live floor tiles. */
export const TONE_TEXT: Record<StatusTone, string> = {
  waiting: "text-sky-700 dark:text-sky-300",
  incall: "text-emerald-700 dark:text-emerald-300",
  paused: "text-amber-700 dark:text-amber-300",
  dispo: "text-violet-700 dark:text-violet-300",
  dead: "text-rose-700 dark:text-rose-300",
  other: "text-zinc-600 dark:text-zinc-300",
};

/**
 * An outcome category's colour as an admin typed it, only when it is a plain hex colour
 * ("#22c55e" or "#2c5"). Anything else -> null (the badge then stays neutral).
 */
export function safeHexColor(color: string | null | undefined): string | null {
  if (!color) return null;
  const value = color.trim();
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) ? value : null;
}

/** Solid fills per tone, for the timeline bands (same hues as the badges). */
export const TONE_FILL: Record<StatusTone, string> = {
  waiting: "bg-sky-500 dark:bg-sky-500",
  incall: "bg-emerald-500 dark:bg-emerald-500",
  paused: "bg-amber-400 dark:bg-amber-500",
  dispo: "bg-violet-500 dark:bg-violet-400",
  dead: "bg-rose-500 dark:bg-rose-400",
  other: "bg-zinc-400 dark:bg-zinc-500",
};

/** Words for a tone, for legends. */
export const TONE_LABEL: Record<StatusTone, string> = {
  waiting: "Waiting (READY)",
  incall: "In call",
  paused: "Paused",
  dispo: "Dispo",
  dead: "Dead",
  other: "Other",
};
