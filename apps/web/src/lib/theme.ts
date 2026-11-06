// Light, dark, or whatever the phone is set to. public/theme.js applies it before the first paint.

export type Theme = "light" | "dark" | "system";
const KEY = "ajo-theme";

export const savedTheme = (): Theme => {
  try {
    const t = localStorage.getItem(KEY);
    return t === "dark" || t === "system" ? t : "light";
  } catch {
    return "light";
  }
};

const apply = (theme: Theme) => {
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
};

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // it lasts until the page closes
  }
  apply(theme);
}

// a phone that changes at sunset takes the app with it
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (savedTheme() === "system") apply("system");
});
