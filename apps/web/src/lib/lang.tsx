import { type ReactNode, useSyncExternalStore } from "react";
import { PIDGIN } from "./pidgin";

// English or Pidgin, one tap. Saved in this browser, and on the account once signed in.
export type Lang = "en" | "pg";
const KEY = "ajo-lang";
const listeners = new Set<() => void>();

const read = (): Lang => {
  try {
    return localStorage.getItem(KEY) === "pg" ? "pg" : "en";
  } catch {
    return "en";
  }
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
};

export function setLanguage(lang: Lang) {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    // the choice just won't be remembered
  }
  document.documentElement.lang = lang === "pg" ? "pcm" : "en";
  for (const fn of listeners) fn();
}

type Vars = Record<string, string | number>;
const fill = (text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? "")) : text;

/** t("{name} receives this cycle", { name }): the English text is the key, and the fallback. */
export function useLang() {
  const lang = useSyncExternalStore(subscribe, read, () => "en" as Lang);
  const t = (english: string, vars?: Vars) => fill(lang === "pg" ? (PIDGIN[english] ?? english) : english, vars);
  return { lang, t };
}

/** Renders *these words* in stamp ink. */
export const inked = (text: string): ReactNode =>
  text.split(/(\*[^*]+\*)/).map((part, i) =>
    part.startsWith("*") ? (
      <span key={i} className="text-hot">
        {part.slice(1, -1)}
      </span>
    ) : (
      part
    ),
  );

export function LangToggle({ light, onChange }: { light?: boolean; onChange?: (lang: Lang) => void }) {
  const { lang } = useLang();
  const cell = (l: Lang, label: string) => (
    <button
      type="button"
      aria-pressed={lang === l}
      onClick={() => {
        setLanguage(l);
        onChange?.(l);
      }}
      className={`min-h-9 px-2.5 font-semibold text-[13px] transition-colors [font-stretch:110%] ${
        lang === l
          ? light
            ? "bg-white text-ink"
            : "bg-ink text-white"
          : light
            ? "text-white hover:text-[#ff7a52]"
            : "text-ink hover:text-hot"
      }`}
    >
      {label}
    </button>
  );
  return (
    <div
      role="group"
      aria-label="Language"
      className={`inline-flex border ${light ? "border-white/60" : "border-ink"}`}
    >
      {cell("en", "English")}
      {cell("pg", "Pidgin")}
    </div>
  );
}
