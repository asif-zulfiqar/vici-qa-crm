// Live floor alerts (agents over a limit): which alerts are new since the last refresh, and the
// "Sound on" choice kept in localStorage. Pure, tested (storage is passed in).
import type { LiveAlert, LiveAlertKind } from "@vici/shared";

export const ALERT_KIND_LABEL: Record<LiveAlertKind, string> = {
  pause: "Paused",
  wait: "Waiting",
  dispo: "In DISPO",
};

/** One alert's identity: the same agent over the same limit stays the same alert. */
export const alertKey = (a: Pick<LiveAlert, "vicidialUser" | "kind">) => `${a.vicidialUser}|${a.kind}`;

/**
 * Keys of alerts that were not there at the last refresh. On the first load (`previous` null)
 * nothing is new: opening the page should not beep for what is already on the floor.
 */
export function newAlertKeys(previous: ReadonlySet<string> | null, alerts: readonly LiveAlert[]): string[] {
  if (previous === null) return [];
  return alerts.map(alertKey).filter((key) => !previous.has(key));
}

export const SOUND_STORAGE_KEY = "vici-qa-crm.live-alerts.sound";

type KeyValueStorage = Pick<Storage, "getItem" | "setItem">;

/** localStorage, or null when the browser refuses it (private mode, blocked storage). */
export function browserStorage(): KeyValueStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Sound is off unless the user turned it on in this browser. */
export function readSoundOn(storage: KeyValueStorage | null): boolean {
  try {
    return storage?.getItem(SOUND_STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

/** Remembers the choice; a storage that refuses (full, blocked) is ignored. */
export function writeSoundOn(storage: KeyValueStorage | null, on: boolean): void {
  try {
    storage?.setItem(SOUND_STORAGE_KEY, on ? "on" : "off");
  } catch {
    // Not remembered; the toggle still works until the page reloads.
  }
}
