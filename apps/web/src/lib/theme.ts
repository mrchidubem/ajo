import { useSyncExternalStore } from "react";

// Light, dark, or whatever the device is set to. public/theme.js applies it before the first paint.

export type Theme = "light" | "dark" | "system";
const KEY = "ajo-theme";
const listeners = new Set<() => void>();

export const savedTheme = (): Theme => {
  try {
    const t = localStorage.getItem(KEY);
    return t === "dark" || t === "system" ? t : "light";
  } catch {
    return "light";
  }
};

export const isDarkNow = (): boolean => {
  if (typeof document !== "undefined") {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "dark") return true;
    if (attr === "light") return false;
  }
  const t = savedTheme();
  return (
    t === "dark" ||
    (t === "system" && typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches)
  );
};

const notify = () => {
  for (const fn of listeners) fn();
};

const apply = (theme: Theme) => {
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  notify();
};

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // lasts until the page closes
  }
  apply(theme);
}

export function toggleTheme() {
  setTheme(isDarkNow() ? "light" : "dark");
}

export function useIsDark(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    isDarkNow,
    () => false,
  );
}

if (typeof window !== "undefined") {
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (savedTheme() === "system") apply("system");
  });
}
