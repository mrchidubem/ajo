import { type ReactNode, useSyncExternalStore } from "react";

// One tap between English, Pidgin, Yoruba, Igbo and Hausa. Saved in this browser, and on the account once signed in.
// The three bigger dictionaries load only for the people who choose them.
export type Lang = "en" | "pg" | "yo" | "ig" | "ha";
const LANGS: Lang[] = ["en", "pg", "yo", "ig", "ha"];
const HTML_LANG: Record<Lang, string> = { en: "en", pg: "pcm", yo: "yo", ig: "ig", ha: "ha" };
const dictionaries: Partial<Record<Lang, Record<string, string>>> = {};
const LOAD: Partial<Record<Lang, () => Promise<Record<string, string>>>> = {
  pg: () => import("./pidgin").then((m) => m.PIDGIN),
  yo: () => import("./lang-yo").then((m) => m.YORUBA),
  ig: () => import("./lang-ig").then((m) => m.IGBO),
  ha: () => import("./lang-ha").then((m) => m.HAUSA),
};
const loadDictionary = async (lang: Lang) => {
  const load = LOAD[lang];
  if (!load || dictionaries[lang]) return;
  dictionaries[lang] = await load();
  loaded++;
  for (const fn of listeners) fn();
};
// Counts dictionaries that have arrived. Part of the snapshot, so a screen redraws when its words arrive:
// with the language alone, "pg" before and "pg" after look the same and React skips the redraw.
let loaded = 0;
const KEY = "ajo-lang";
const listeners = new Set<() => void>();

const read = (): Lang => {
  try {
    const saved = localStorage.getItem(KEY) as Lang | null;
    return saved && LANGS.includes(saved) ? saved : "en";
  } catch {
    return "en";
  }
};
const subscribe = (fn: () => void) => {
  // another tab, or the page around a preview frame, chose a language: its words must load here too
  const chosenElsewhere = () => {
    void loadDictionary(read()).catch(() => {});
    fn();
  };
  listeners.add(fn);
  window.addEventListener("storage", chosenElsewhere);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", chosenElsewhere);
  };
};

export function setLanguage(lang: Lang) {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    // the choice just won't be remembered
  }
  document.documentElement.lang = HTML_LANG[lang];
  void loadDictionary(lang).catch(() => {}); // no dictionary yet: English shows, and nothing breaks
  for (const fn of listeners) fn();
}

// When this browser last picked a language by hand. An account answer asked for before that is older than the choice.
let chosenAt = -1;
const choose = (lang: Lang) => {
  chosenAt = performance.now();
  setLanguage(lang);
};

/** The account's saved language, unless the person picked another after the account was asked (askedAt = performance.now()). */
export function applyAccountLanguage(lang: Lang, askedAt: number) {
  if (chosenAt >= askedAt) return;
  setLanguage(lang);
}

type Vars = Record<string, string | number>;
/** The saved language is in place before the first paint, so nobody sees a flash of English. */
export const languageReady = () => loadDictionary(read()).catch(() => {});
const fill = (text: string, vars?: Vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? "")) : text;

/** t("{name} receives this cycle", { name }): the English text is the key, and the fallback. */
export function useLang() {
  const snapshot = useSyncExternalStore(
    subscribe,
    () => `${read()}|${loaded}`,
    () => "en|0",
  );
  const lang = snapshot.split("|")[0] as Lang;
  const t = (english: string, vars?: Vars) => fill(dictionaries[lang]?.[english] ?? english, vars);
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

const DRAFT: Partial<Record<Lang, string>> = {
  yo: "Ìtúmọ̀ àkọ́kọ́ ni èyí. A ń ṣàyẹ̀wò rẹ̀.",
  ig: "Nke a bụ ntụgharị mbụ. A ka na-enyocha ya.",
  ha: "Wannan fassarar farko ce. Ana dubawa.",
};

const NAMES: [Lang, string][] = [
  ["en", "English"],
  ["pg", "Pidgin"],
  ["yo", "Yorùbá"],
  ["ig", "Igbo"],
  ["ha", "Hausa"],
];

/** The small one, for a top bar: one control, the phone's own list. Settings keeps the full row. */
export function LangSelect({ light }: { light?: boolean }) {
  const { lang } = useLang();
  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">Language</span>
      <select
        value={lang}
        onChange={(e) => choose(e.target.value as Lang)}
        className={`min-h-9 cursor-pointer appearance-none bg-transparent py-1 pr-6 pl-1 font-medium text-[14px] outline-offset-2 ${light ? "text-white" : "text-ink"}`}
      >
        {NAMES.map(([l, name]) => (
          <option key={l} value={l} lang={HTML_LANG[l]} className="text-ink">
            {name}
          </option>
        ))}
      </select>
      <span aria-hidden className="pointer-events-none absolute right-1 text-[10px]">
        ▾
      </span>
    </label>
  );
}

export function LangToggle({ light, onChange }: { light?: boolean; onChange?: (lang: Lang) => void }) {
  const { lang } = useLang();
  const cell = (l: Lang, label: string) => (
    <button
      type="button"
      aria-pressed={lang === l}
      onClick={() => {
        choose(l);
        onChange?.(l);
      }}
      lang={HTML_LANG[l]}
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
    <div className="min-w-0">
      <div
        role="group"
        aria-label="Language"
        className={`inline-flex flex-wrap border ${light ? "border-white/60" : "border-ink"}`}
      >
        {cell("en", "English")}
        {cell("pg", "Pidgin")}
        {cell("yo", "Yorùbá")}
        {cell("ig", "Igbo")}
        {cell("ha", "Hausa")}
      </div>
      {DRAFT[lang] && (
        <p lang={HTML_LANG[lang]} className={`mt-1 text-[12.5px] ${light ? "text-white/80" : "text-muted"}`}>
          {DRAFT[lang]}
        </p>
      )}
    </div>
  );
}
