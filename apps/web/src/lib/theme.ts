// Light, dark or "system" (follow the computer). The choice is kept in localStorage under
// THEME_STORAGE_KEY; index.html applies it before the first paint with the same key and rule
// (so dark mode never flashes white). Change both together.
import { createStoredChoice } from "./stored-choice";

export type ThemeChoice = "light" | "dark" | "system";
export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "vici-qa-crm.theme";

export const THEME_CHOICES: readonly { value: ThemeChoice; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

/** Anything unknown (nothing stored yet, an old value) means "system". */
export function parseThemeChoice(raw: string | null): ThemeChoice {
  return raw === "light" || raw === "dark" ? raw : "system";
}

/** The theme to show for a choice. */
export function resolveTheme(choice: ThemeChoice, systemDark: boolean): Theme {
  if (choice === "system") return systemDark ? "dark" : "light";
  return choice;
}

export const themeChoice = createStoredChoice(THEME_STORAGE_KEY, parseThemeChoice);

const darkQuery = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

/** The theme shown now. */
export function currentTheme(): Theme {
  return resolveTheme(themeChoice.get(), darkQuery()?.matches ?? false);
}

/** Puts the theme on <html>: the `dark` class (Tailwind) and color-scheme (scrollbars, inputs). */
export function applyTheme(): void {
  const theme = currentTheme();
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

/**
 * Keeps <html> in step with the choice, with the computer's setting (for "system") and with
 * other tabs. Called once in main.tsx.
 */
export function startThemeSync(): void {
  applyTheme();
  themeChoice.subscribe(applyTheme);
  darkQuery()?.addEventListener("change", applyTheme);
}
