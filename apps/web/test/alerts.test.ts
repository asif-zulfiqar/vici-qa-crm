import { describe, expect, it } from "vitest";
import type { LiveAlert } from "@vici/shared";
import { alertKey, newAlertKeys, readSoundOn, SOUND_STORAGE_KEY, writeSoundOn } from "../src/lib/alerts";

const alert = (user: string, kind: LiveAlert["kind"]): LiveAlert => ({
  vicidialUser: user,
  fullName: null,
  userGroup: "agents",
  kind,
  status: kind === "pause" ? "PAUSED" : kind === "wait" ? "READY" : "DISPO",
  pauseCode: kind === "pause" ? "BREAK" : null,
  secondsInStatus: 1000,
  statusStartKnown: true,
  limitSec: 900,
});

describe("newAlertKeys", () => {
  it("finds nothing new on the first load", () => {
    expect(newAlertKeys(null, [alert("1004", "pause")])).toEqual([]);
  });

  it("finds alerts that were not there before", () => {
    const previous = new Set([alertKey(alert("1004", "pause"))]);
    expect(newAlertKeys(previous, [alert("1004", "pause"), alert("1001", "wait"), alert("1004", "dispo")])).toEqual([
      "1001|wait",
      "1004|dispo",
    ]);
  });

  it("an alert that went away and came back is new again", () => {
    expect(newAlertKeys(new Set(), [alert("1004", "pause")])).toEqual(["1004|pause"]);
  });
});

/** A storage double: a Map, or one that throws like a blocked localStorage. */
function memoryStorage() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), map };
}
const throwing = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
};

describe("sound choice", () => {
  it("is off until turned on, and remembered", () => {
    const storage = memoryStorage();
    expect(readSoundOn(storage)).toBe(false);
    writeSoundOn(storage, true);
    expect(storage.map.get(SOUND_STORAGE_KEY)).toBe("on");
    expect(readSoundOn(storage)).toBe(true);
    writeSoundOn(storage, false);
    expect(readSoundOn(storage)).toBe(false);
  });

  it("never throws when storage is missing or blocked", () => {
    expect(readSoundOn(null)).toBe(false);
    expect(readSoundOn(throwing)).toBe(false);
    expect(() => writeSoundOn(throwing, true)).not.toThrow();
    expect(() => writeSoundOn(null, true)).not.toThrow();
  });
});
