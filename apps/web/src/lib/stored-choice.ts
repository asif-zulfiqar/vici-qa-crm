// A small choice remembered in this browser (theme, table density), readable from any
// component. React reads it with useSyncExternalStore (see src/hooks/use-stored-choice.ts), so
// every component that shows the choice updates together, and a change in another tab follows.
// Storage that refuses (private mode, blocked) is ignored: the choice then lasts until reload.
import { browserStorage } from "./alerts";

type KeyValueStorage = Pick<Storage, "getItem" | "setItem">;

export type StoredChoice<T extends string> = {
  key: string;
  get: () => T;
  set: (value: T) => void;
  subscribe: (listener: () => void) => () => void;
};

export function createStoredChoice<T extends string>(
  key: string,
  parse: (raw: string | null) => T,
  storage: () => KeyValueStorage | null = browserStorage,
): StoredChoice<T> {
  const listeners = new Set<() => void>();
  let cached: T | undefined;

  const read = (): T => {
    try {
      return parse(storage()?.getItem(key) ?? null);
    } catch {
      return parse(null);
    }
  };

  const get = (): T => (cached ??= read());

  const set = (value: T) => {
    cached = value;
    try {
      storage()?.setItem(key, value);
    } catch {
      // Not remembered; the choice still works until the page reloads.
    }
    for (const listener of listeners) listener();
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    // Another tab changed it: read it again.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key) return;
      cached = read();
      listener();
    };
    if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
    };
  };

  return { key, get, set, subscribe };
}
