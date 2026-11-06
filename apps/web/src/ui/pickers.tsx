import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { dayFull, dayLong, todayInLagos } from "../lib/format";
import { chooseLanguage, DRAFT, HTML_LANG, LANGUAGE_NAMES, type Lang, useLang } from "../lib/lang";
import { Dialog, fieldClass, Icon } from ".";

// Ajo's own lists and calendar. On a phone they rise from the bottom, where a thumb can reach them.
// On a bigger screen they open beside the thing you tapped. The keyboard and screen readers work the same in both.

const isPhone = () => window.matchMedia("(max-width: 767px)").matches;

/** Under the trigger if there's room, above it if not, and never off the screen. */
function usePlace(anchor: React.RefObject<HTMLElement | null>, height: number) {
  const [place, setPlace] = useState<React.CSSProperties>({ visibility: "hidden" });
  useLayoutEffect(() => {
    const r = anchor.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.max(r.width, 300);
    const room = window.innerHeight - r.bottom;
    setPlace({
      position: "absolute",
      left: Math.max(12, Math.min(r.left, window.innerWidth - width - 12)),
      top: room > height + 12 ? r.bottom + 6 : Math.max(12, r.top - height - 6),
      width,
    });
  }, [anchor, height]);
  return place;
}

function Pop({
  label,
  anchor,
  onClose,
  height,
  children,
}: {
  label: string;
  anchor: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  height: number;
  children: ReactNode;
}) {
  const place = usePlace(anchor, height);
  const phone = isPhone();
  return createPortal(
    <Dialog
      label={label}
      onClose={onClose}
      closeOnBackdrop
      className={phone ? "flex items-end bg-ink/60" : ""}
      panelClass={phone ? "paper sheet w-full max-h-[80svh] overflow-hidden" : "paper overflow-hidden shadow-xl"}
      panelStyle={phone ? undefined : place}
    >
      {children}
    </Dialog>,
    document.body,
  );
}

type Option = { value: string; label: string; lang?: string };

function OptionList({
  label,
  options,
  value,
  onPick,
}: { label: string; options: Option[]; value: string; onPick: (v: string) => void }) {
  const { t } = useLang();
  const id = useId();
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const long = options.length > 6;
  const shown = options.filter((o) => o.label.toLowerCase().includes(query.trim().toLowerCase()));
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value),
    ),
  );
  const at = Math.min(active, Math.max(0, shown.length - 1));
  useEffect(() => {
    // after the dialog has taken focus for itself
    const timer = window.setTimeout(() => (long ? search.current : list.current)?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [long]);
  useEffect(() => {
    list.current?.querySelector(`[data-at="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(Math.min(at + 1, shown.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(Math.max(at - 1, 0));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(shown.length - 1);
    } else if (e.key === "Enter" || (e.key === " " && !long)) {
      e.preventDefault();
      const o = shown[at];
      if (o) onPick(o.value);
    }
  };
  return (
    <div>
      <p className="border-line border-b px-4 py-3 font-bold text-[15px] [font-stretch:112%] md:hidden">{label}</p>
      {long && (
        <div className="border-line border-b p-2">
          <input
            ref={search}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKey}
            aria-label={t("Search")}
            aria-controls={id}
            aria-activedescendant={shown[at] ? `${id}-${at}` : undefined}
            placeholder={t("Search")}
            className="min-h-11 w-full bg-sunk px-3 text-[16px] outline-none [&::-webkit-search-cancel-button]:appearance-none"
          />
        </div>
      )}
      <div
        ref={list}
        id={id}
        role="listbox"
        aria-label={label}
        tabIndex={long ? -1 : 0}
        onKeyDown={onKey}
        aria-activedescendant={!long && shown[at] ? `${id}-${at}` : undefined}
        className="max-h-[min(50svh,320px)] overflow-y-auto py-1 outline-none"
      >
        {shown.map((o, i) => (
          // biome-ignore lint/a11y/useFocusableInteractive: the list holds the focus, and names the active option
          // biome-ignore lint/a11y/useKeyWithClickEvents: the list handles the keyboard for every option
          <div
            key={o.value}
            id={`${id}-${i}`}
            data-at={i}
            role="option"
            lang={o.lang}
            aria-selected={o.value === value}
            onClick={() => onPick(o.value)}
            onMouseEnter={() => setActive(i)}
            className={`flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-2 text-[16px] ${i === at ? "bg-sunk" : ""} ${o.value === value ? "font-semibold" : ""}`}
          >
            {o.label}
            {o.value === value && <Icon name="check" size={16} />}
          </div>
        ))}
        {!shown.length && <p className="px-4 py-6 text-center text-[15px] text-muted">{t("Nothing matches that.")}</p>}
      </div>
    </div>
  );
}

/** Choose one from a list. */
export function Picker({
  label,
  value,
  onChange,
  options,
  placeholder,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  placeholder?: string;
  error?: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const chosen = options.find((o) => o.value === value);
  return (
    <div>
      <label htmlFor={id} className="font-semibold text-[14px] text-ink">
        {label}
      </label>
      <button
        ref={trigger}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={!!error || undefined}
        onClick={() => setOpen(true)}
        className={`${fieldClass} flex items-center justify-between gap-2 text-left ${chosen ? "" : "text-muted"} ${error ? "border-hot focus:border-hot" : ""}`}
      >
        <span className="truncate">{chosen?.label ?? placeholder ?? " "}</span>
        <Icon name="dn" size={15} className="shrink-0" />
      </button>
      {error && <p className="mt-1.5 text-[13.5px] text-hot">{error}</p>}
      {open && (
        <Pop
          label={label}
          anchor={trigger}
          onClose={() => setOpen(false)}
          height={Math.min(options.length * 48 + 60, 380)}
        >
          <OptionList
            label={label}
            options={options}
            value={value}
            onPick={(v) => {
              onChange(v);
              setOpen(false);
            }}
          />
        </Pop>
      )}
    </div>
  );
}

/** In Settings: the same list, with the note that three of the languages are still drafts. */
export function LanguagePicker({ onChange }: { onChange?: (lang: Lang) => void }) {
  const { t, lang } = useLang();
  return (
    <div>
      <Picker
        label={t("Language")}
        value={lang}
        onChange={(v) => {
          chooseLanguage(v as Lang);
          onChange?.(v as Lang);
        }}
        options={LANGUAGE_NAMES.map(([l, name]) => ({ value: l, label: name, lang: HTML_LANG[l] }))}
      />
      {DRAFT[lang] && (
        <p lang={HTML_LANG[lang]} className="mt-1.5 text-[13px] text-muted">
          {DRAFT[lang]}
        </p>
      )}
    </div>
  );
}

/** The small one for a top bar: the language you're reading in, one tap from any other. */
export function LangSelect({ light }: { light?: boolean }) {
  const { lang } = useLang();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const name = LANGUAGE_NAMES.find(([l]) => l === lang)?.[1] ?? "English";
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Language: ${name}`}
        onClick={() => setOpen(true)}
        className={`inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap px-1 font-medium text-[14px] ${light ? "text-white" : "text-ink"}`}
      >
        {name}
        <Icon name="dn" size={12} />
      </button>
      {open && (
        <Pop label="Language" anchor={trigger} onClose={() => setOpen(false)} height={300}>
          <OptionList
            label="Language"
            options={LANGUAGE_NAMES.map(([l, n]) => ({ value: l, label: n, lang: HTML_LANG[l] }))}
            value={lang}
            onPick={(v) => {
              chooseLanguage(v as Lang);
              setOpen(false);
            }}
          />
        </Pop>
      )}
    </>
  );
}

// ---------- A calendar ----------

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const parts = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return { y: y!, m: m! - 1, d: d! };
};
const shift = (day: string, by: number) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
const monthTitle = (y: number, m: number) =>
  new Date(Date.UTC(y, m, 15)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const DAYS = ["M", "T", "W", "T", "F", "S", "S"];

function Calendar({
  label,
  value,
  min,
  onPick,
}: { label: string; value: string; min?: string; onPick: (day: string) => void }) {
  const { t } = useLang();
  const today = todayInLagos();
  const [focus, setFocus] = useState(value || (min && min > today ? min : today));
  const { y, m } = parts(focus);
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const first = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7; // Monday is 0
  const length = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const allowed = (day: string) => !min || day >= min;
  // biome-ignore lint/correctness/useExhaustiveDependencies: follow the day in focus as it moves
  useEffect(() => {
    const timer = window.setTimeout(() => {
      grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    }, 0);
    moved.current = true;
    return () => window.clearTimeout(timer);
  }, [focus]);
  const goMonth = (by: number) => {
    const d = new Date(Date.UTC(y, m + by, 1));
    const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    setFocus(iso(d.getUTCFullYear(), d.getUTCMonth(), Math.min(parts(focus).d, lastDay)));
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (step[e.key]) {
      e.preventDefault();
      setFocus(shift(focus, step[e.key]!));
    } else if (e.key === "PageUp") {
      e.preventDefault();
      goMonth(-1);
    } else if (e.key === "PageDown") {
      e.preventDefault();
      goMonth(1);
    }
  };
  const nav = "grid size-11 place-items-center hover:bg-sunk";
  return (
    <div className="p-3">
      <p className="px-1 pb-1 font-bold text-[15px] [font-stretch:112%] md:hidden">{label}</p>
      <div className="flex items-center gap-1">
        <button type="button" className={nav} aria-label={t("Previous month")} onClick={() => goMonth(-1)}>
          <Icon name="left" size={18} />
        </button>
        <p aria-live="polite" className="flex-1 text-center font-bold text-[16px] [font-stretch:112%]">
          {monthTitle(y, m)}
        </p>
        <button type="button" className={nav} aria-label={t("Next month")} onClick={() => goMonth(1)}>
          <Icon name="arrow" size={18} />
        </button>
      </div>
      <div className="mt-1 grid grid-cols-7 text-center font-semibold text-[12px] text-muted">
        {DAYS.map((d, i) => (
          <span key={`${d}${i}`} aria-hidden className="py-1">
            {d}
          </span>
        ))}
      </div>
      <div ref={grid} onKeyDown={onKey} className="grid grid-cols-7 gap-y-0.5">
        {Array.from({ length: first }, (_, i) => (
          <span key={`gap-${i}`} />
        ))}
        {Array.from({ length }, (_, i) => {
          const day = iso(y, m, i + 1);
          const picked = day === value;
          return (
            <button
              key={day}
              type="button"
              disabled={!allowed(day)}
              tabIndex={day === focus ? 0 : -1}
              aria-label={dayFull(day)}
              aria-pressed={picked}
              onClick={() => onPick(day)}
              className={`num mx-auto grid size-11 place-items-center text-[15px] disabled:text-muted disabled:opacity-40 ${
                picked ? "rounded-[10px] bg-ink font-bold text-white" : "rounded-[10px] hover:bg-sunk"
              } ${day === today && !picked ? "underline decoration-2 decoration-hot underline-offset-4" : ""}`}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Choose a day. */
export function DateField({
  label,
  value,
  onChange,
  min,
  error,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (day: string) => void;
  min?: string;
  error?: string;
  placeholder?: string;
}) {
  const { t } = useLang();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="font-semibold text-[14px] text-ink">
        {label}
      </label>
      <button
        ref={trigger}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={!!error || undefined}
        onClick={() => setOpen(true)}
        className={`${fieldClass} flex items-center justify-between gap-2 text-left ${value ? "" : "text-muted"} ${error ? "border-hot focus:border-hot" : ""}`}
      >
        <span className="truncate">{value ? dayLong(value) : (placeholder ?? t("Choose a date"))}</span>
        <Icon name="calendar" size={18} className="shrink-0" />
      </button>
      {error && <p className="mt-1.5 text-[13.5px] text-hot">{error}</p>}
      {open && (
        <Pop label={label} anchor={trigger} onClose={() => setOpen(false)} height={400}>
          <Calendar
            label={label}
            value={value}
            min={min}
            onPick={(day) => {
              onChange(day);
              setOpen(false);
            }}
          />
        </Pop>
      )}
    </div>
  );
}
