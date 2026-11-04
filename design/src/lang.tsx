import { useSyncExternalStore } from "react";

// English or Pidgin, one tap. Stored per browser and shared with the live previews on the website.
type Lang = "en" | "pg";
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
export function useLang() {
  const lang = useSyncExternalStore(subscribe, read, () => "en" as Lang);
  const setLang = (l: Lang) => {
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* the choice just won't persist */
    }
    listeners.forEach((fn) => fn());
  };
  return { lang, setLang, t: <T,>(en: T, pg: T) => (lang === "pg" ? pg : en) };
}

export function LangToggle({ light }: { light?: boolean }) {
  const { lang, setLang } = useLang();
  const cell = (l: Lang, label: string) => (
    <button type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={`min-h-9 px-2.5 text-[13px] font-semibold [font-stretch:110%] transition-colors ${lang === l ? (light ? "bg-white text-ink" : "bg-ink text-white") : light ? "text-white hover:text-[#ff7a52]" : "text-ink hover:text-hot"}`}>{label}</button>
  );
  return <div role="group" aria-label="Language" className={`inline-flex border ${light ? "border-white/60" : "border-ink"}`}>{cell("en", "English")}{cell("pg", "Pidgin")}</div>;
}
