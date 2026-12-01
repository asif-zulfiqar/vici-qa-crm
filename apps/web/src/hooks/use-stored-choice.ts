// Reads a remembered choice (theme, table density) and re-renders when it changes.
// useSyncExternalStore is React's way to read a value kept outside React: every component that
// reads the same choice sees the same value at the same time.
import { useSyncExternalStore } from "react";
import type { StoredChoice } from "@/lib/stored-choice";

export function useStoredChoice<T extends string>(choice: StoredChoice<T>): [T, (value: T) => void] {
  const value = useSyncExternalStore(choice.subscribe, choice.get, choice.get);
  return [value, choice.set];
}
