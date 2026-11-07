import type { ButtonHTMLAttributes, CSSProperties, InputHTMLAttributes, ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, api } from "../lib/api";
import { useLang } from "../lib/lang";
import type { Query } from "../lib/use-query";

/** Makes stamps look like real ink: worn and slightly uneven. Rendered once at the app root. */
export const InkFilter = () => (
  <svg width="0" height="0" aria-hidden style={{ position: "absolute" }}>
    <filter id="ink-s">
      <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="1" seed="3" result="n" />
      <feDisplacementMap in="SourceGraphic" in2="n" scale="0.7" />
    </filter>
    <filter id="ink">
      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" result="n" />
      <feDisplacementMap in="SourceGraphic" in2="n" scale="1.6" result="d" />
      <feTurbulence type="fractalNoise" baseFrequency="0.35" numOctaves="3" seed="9" result="w" />
      <feColorMatrix in="w" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.6 2.5" result="m" />
      <feComposite in="d" in2="m" operator="in" />
    </filter>
  </svg>
);

const STAMP_SIZE = {
  s: "stamp-s px-2 py-1 text-[14px]",
  m: "px-3 py-2 text-[20px]",
  l: "border-4 px-3 py-2 text-[28px] sm:px-5 sm:py-3 sm:text-[44px]",
  wide: "border-4 px-3 py-2 text-[20px] sm:px-5 sm:py-3 sm:text-[44px]",
};
export const Stamp = ({
  children = "PAID",
  size = "s",
  r = -8,
  land,
}: { children?: ReactNode; size?: keyof typeof STAMP_SIZE; r?: number; land?: boolean }) => (
  <span
    className={`stamp ${land ? "stamp-land" : ""} ${STAMP_SIZE[size]}`}
    style={{ "--r": `${r}deg` } as CSSProperties}
  >
    {children}
  </span>
);
/** A different lean per row, so a column of stamps looks hand-pressed. */
export const stampLean = (i: number) => [-7, 4, -3, 6, -9][i % 5]!;

/** The signature: a ring made of the members' names. Paid names are solid; an unpaid name is only an outline. */
export function NameRing({
  names,
  unpaid = [],
  size = 600,
  light,
  children,
  label,
}: { names: string[]; unpaid?: number[]; size?: number; light?: boolean; children?: ReactNode; label: string }) {
  const id = useId();
  const r = size / 2 - size * 0.075;
  const c = 2 * Math.PI * r;
  const longest = Math.max(1, ...names.map((n) => n.length));
  const font = Math.min(size * 0.082, ((c / Math.max(1, names.length)) * 0.88) / (longest * 0.82));
  const ink = light ? "#ffffff" : "#0d0d0d";
  return (
    <div style={{ width: "100%", maxWidth: size, aspectRatio: "1 / 1" }} className="relative mx-auto">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="block size-full overflow-visible">
        <defs>
          <path id={id} d={`M ${size / 2} ${size / 2 - r} a ${r} ${r} 0 1 1 -0.01 0`} fill="none" />
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r - font * 0.5} fill="none" stroke={ink} strokeWidth={2} />
        <g className="turning">
          {names.map((n, i) => {
            const out = unpaid.includes(i);
            return (
              <text
                key={i}
                style={{ fontSize: font, fontWeight: 800, fontStretch: "125%", letterSpacing: "0.01em" }}
                className="name-seg"
                fill={out ? "transparent" : ink}
                stroke={out ? (light ? "#ff6a3d" : "#c9320f") : "none"}
                strokeWidth={out ? 1.4 : 0}
              >
                <textPath
                  href={`#${id}`}
                  startOffset={`${((i + 0.5) / names.length) * 100}%`}
                  textAnchor="middle"
                  textLength={(c / names.length) * 0.88}
                  lengthAdjust="spacing"
                >
                  {n.toUpperCase()}
                </textPath>
              </text>
            );
          })}
          {names.map((_, i) => {
            const a = (i / names.length) * 2 * Math.PI - Math.PI / 2;
            return (
              <circle
                key={i}
                cx={size / 2 + (r + font * 0.32) * Math.cos(a)}
                cy={size / 2 + (r + font * 0.32) * Math.sin(a)}
                r={size * 0.008}
                fill={ink}
              />
            );
          })}
        </g>
      </svg>
      {children && (
        <div className="absolute inset-0 flex flex-col items-center justify-center px-[18%] text-center">
          {children}
        </div>
      )}
    </div>
  );
}

/** A collector's card row: one box per member, ticked off as they pay. */
type BtnKind = "hot" | "ink" | "line" | "ghost";
type BtnSize = "s" | "m" | "l";
const btnClass = (kind: BtnKind = "ink", size: BtnSize = "m") =>
  `inline-flex items-center justify-center gap-2 rounded-[10px] font-semibold whitespace-nowrap select-none transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 ${
    { s: "min-h-9 px-3 text-[13.5px]", m: "min-h-11 px-4 text-[14.5px]", l: "min-h-[52px] px-6 text-[16px]" }[size]
  } ${
    {
      hot: "bg-hot text-white hover:bg-hot-2",
      ink: "btn-ink bg-ink text-white hover:bg-[#2b2b30]",
      line: "btn-line border border-ink/20 bg-white text-ink hover:border-ink/40 hover:bg-sunk",
      ghost: "text-ink hover:bg-sunk",
    }[kind]
  }`;
export const Button = ({
  kind,
  size,
  className = "",
  children,
  ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: BtnKind; size?: BtnSize }) => (
  <button type="button" {...p} className={`${btnClass(kind, size)} ${className}`}>
    {/* a form's button is only ever switched off while it is sending */}
    {p.type === "submit" && p.disabled && <Spinner />}
    {children}
  </button>
);
export const LinkButton = ({
  to,
  kind,
  size,
  children,
  className = "",
}: { to: string; kind?: BtnKind; size?: BtnSize; children: ReactNode; className?: string }) => (
  <Link to={to} className={`${btnClass(kind, size)} ${className}`}>
    {children}
  </Link>
);
export const TextLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="font-semibold text-[14px] underline underline-offset-4 hover:text-hot">
    {children}
  </Link>
);

/** The cover: solid ink, edge to edge, under the top bar. `top` is for the first one on a screen. */
export const Cover = ({
  children,
  top,
  className = "",
}: { children: ReactNode; top?: boolean; className?: string }) => (
  <div className={`cover -mx-4 overflow-x-clip md:-mx-10 ${top ? "-mt-7 md:-mt-12" : ""} ${className}`}>
    <div className="relative mx-auto max-w-[1320px] px-4 md:px-10">{children}</div>
  </div>
);
/** A page of the book, with its heading. */
export const Paper = ({
  title,
  right,
  children,
  className = "",
}: { title?: string; right?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`paper ${className}`}>
    {title && (
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-line border-b px-4 py-4 md:px-6">
        <h2 className="text-[20px]">{title}</h2>
        {right}
      </div>
    )}
    {children}
  </section>
);

/** A section of the book: a sheet of paper on the desk. */
export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <section className={`paper px-4 md:px-6 ${className}`}>{children}</section>
);
export const CardHead = ({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) => (
  <div className="flex flex-wrap items-baseline justify-between gap-3 border-line border-b py-4">
    <div className="flex flex-wrap items-baseline gap-x-3">
      <h2 className="text-[19px]">{title}</h2>
      {sub && <p className="text-[14px] text-muted">{sub}</p>}
    </div>
    {right}
  </div>
);

const TONES = { good: "text-good", hot: "text-hot", warn: "text-warn", none: "text-ink-2", ink: "text-ink" };
export const Badge = ({ tone = "none", children }: { tone?: keyof typeof TONES; children: ReactNode }) => (
  <span className={`tiny-caps inline-flex items-center gap-1.5 whitespace-nowrap ${TONES[tone]}`}>
    <span aria-hidden className="size-1.5 bg-current" />
    {children}
  </span>
);

/** A member's chop: their initials, stamped. */
export const Avatar = ({ name, size = 28, photoOf }: { name: string; size?: number; photoOf?: string | null }) => {
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => {
    if (!photoOf) return setPhoto(null);
    let gone = false;
    let made: string | null = null;
    void api.picture(`/photos/${photoOf}`).then((url) => {
      made = url;
      if (!gone) setPhoto(url);
    });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [photoOf]);
  const initials = name
    .split(" ")
    .map((x) => x[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const code = [...name].reduce((a, c) => a + c.charCodeAt(0), 0);
  const inks = [
    "var(--chop-0, #0d0d0d)",
    "var(--chop-1, #c9320f)",
    "var(--chop-2, #1f2a6b)",
    "var(--chop-3, #0f6b4c)",
    "var(--chop-4, #6b1f5a)",
  ];
  if (photo) {
    return (
      <img
        src={photo}
        alt=""
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="shrink-0 border border-ink object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden
      style={{
        width: size,
        height: size,
        fontSize: size * 0.42,
        color: inks[code % inks.length],
        transform: `rotate(${(code % 9) - 4}deg)`,
        borderWidth: Math.max(1.5, size * 0.05),
      }}
      className="type stamp-s grid shrink-0 place-items-center border-current font-bold"
    >
      {initials}
    </span>
  );
};

export const Stat = ({ label, value, note, hot }: { label: string; value: string; note?: string; hot?: boolean }) => (
  <div className="min-w-0">
    <p className="tiny-caps text-muted">{label}</p>
    <p
      className={`display mt-2 whitespace-nowrap ${value.length > 9 ? "text-[17px]" : "text-[21px]"} sm:text-[26px] md:text-[34px] ${hot ? "text-hot" : ""}`}
    >
      {value}
    </p>
    {note && <p className="mt-1.5 text-[13px] text-muted">{note}</p>}
  </div>
);

/** The one look of every text box and list in the app. */
const fieldBase =
  "block min-h-12 w-full rounded-[10px] border border-ink/15 bg-white px-3.5 text-[16px] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted/70 hover:border-ink/30 focus:border-ink focus:shadow-[0_0_0_3px_rgb(13_13_13/0.07)] disabled:bg-sunk disabled:text-muted";
export const fieldClass = `mt-1.5 ${fieldBase}`;

export function Field({
  label,
  hint,
  error,
  id,
  prefix,
  type,
  ...p
}: { label: string; hint?: string; error?: string; prefix?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const { t } = useLang();
  const auto = useId();
  const [shown, setShown] = useState(false);
  const fid = id ?? auto;
  const note = `${fid}-note`;
  const secret = type === "password";
  return (
    <div>
      <label htmlFor={fid} className="font-medium text-[13.5px] text-ink">
        {label}
      </label>
      <div className="relative mt-1.5">
        {prefix && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[16px] text-muted"
          >
            {prefix}
          </span>
        )}
        <input
          id={fid}
          type={secret && shown ? "text" : type}
          {...p}
          aria-invalid={!!error || undefined}
          aria-describedby={error || hint ? note : undefined}
          className={`${fieldBase} ${prefix ? "pl-8" : ""} ${secret ? "pr-[72px]" : ""} ${error ? "border-hot focus:border-hot focus:shadow-[0_0_0_3px_rgb(201_50_15/0.12)]" : ""}`}
        />
        {secret && (
          <button
            type="button"
            onClick={() => setShown(!shown)}
            className="absolute top-1/2 right-1.5 min-h-9 -translate-y-1/2 rounded-lg px-2.5 font-medium text-[13.5px] text-muted transition-colors hover:bg-sunk hover:text-ink"
          >
            {shown ? t("Hide") : t("Show")}
          </button>
        )}
      </div>
      {(error || hint) && (
        <p id={note} className={`mt-1.5 text-[13px] leading-snug ${error ? "text-hot" : "text-muted"}`}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function Toggle({
  label,
  on,
  onChange,
  disabled,
}: { label: string; on: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="group grid min-h-11 shrink-0 cursor-pointer place-items-center disabled:opacity-50"
    >
      <span
        className={`switch relative block h-[30px] w-[50px] rounded-full transition-colors duration-200 ${on ? "switch-on bg-ink" : "bg-ink/25"}`}
      >
        <span
          className={`absolute top-[2px] left-[2px] block size-[26px] rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.3)] transition-transform duration-200 ease-[cubic-bezier(0.3,1.2,0.5,1)] ${on ? "translate-x-5" : ""}`}
        />
      </span>
    </button>
  );
}

export const Page = ({
  title,
  sub,
  right,
  children,
}: { title: string; sub?: string; right?: ReactNode; children: ReactNode }) => (
  <div className="rise desk">
    <Cover top>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 py-7 md:py-12">
        <div className="min-w-0">
          <h1 className="display text-[36px] md:text-[60px]">{title}</h1>
          {sub && <p className="mt-3 max-w-[64ch] text-[15px] text-ink-2 md:text-[17px]">{sub}</p>}
        </div>
        {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
      </div>
    </Cover>
    <div className="mx-auto mt-5 max-w-[1240px] md:mt-8">{children}</div>
  </div>
);

export const Scroll = ({ children }: { children: ReactNode }) => <div className="overflow-x-auto">{children}</div>;
export const th = "px-4 py-2.5 text-left tiny-caps font-normal whitespace-nowrap text-muted first:pl-0 last:pr-0";
export const td = "px-4 py-3 align-middle first:pl-0 last:pr-0";

const ICONS: Record<string, string> = {
  bell: "M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15L6 16ZM10 21a2 2 0 0 0 4 0",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16.2 16.2 21 21",
  plus: "M12 5v14M5 12h14",
  check: "M5 12.500l4.500 4.500L19 7.500",
  x: "M6 6l12 12M18 6L6 18",
  down: "M12 4v12M6 11l6 6 6-6M5 21h14",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  arrow: "M4 12h16M14 6l6 6-6 6",
  right: "M9 6l6 6-6 6",
  home: "M4 11.5 12 4l8 7.5M6 10v10h12V10",
  card: "M3 6h18v12H3zM3 10h18M7 15h4",
  sliders: "M4 7h9M17 7h3M4 17h3M11 17h9M13 5v4h4V5zM7 15v4h4v-4z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM5 20c1-4 4-6 7-6s6 2 7 6",
  left: "M20 12H4M10 6l-6 6 6 6",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  up: "M12 19V5M6 11l6-6 6 6",
  dn: "M12 5v14M6 13l6 6 6-6",
  lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 017 0v3",
  alert: "M12 4l9 16H3zM12 10v4M12 17.500v.1",
  bank: "M3 10l9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 21h18",
  ring: "M12 3a9 9 0 109 9",
  mail: "M3 6h18v12H3zM3 7l9 7 9-7",
};
export const Icon = ({
  name,
  size = 18,
  className = "",
}: { name: keyof typeof ICONS; size?: number; className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="square"
    strokeLinejoin="miter"
    aria-hidden
    className={`shrink-0 ${className}`}
  >
    <path d={ICONS[name]} />
  </svg>
);

export const Spinner = () => (
  <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />
);

/** What every screen shows while it loads, or when it can't: the shape of what's coming, not a spinner. */
export function Loading({ rows = 3 }: { rows?: number }) {
  const { t } = useLang();
  return (
    <div role="status" className="mx-auto max-w-[1240px]">
      <span className="sr-only">{t("Opening the book")}</span>
      <div className="grid gap-3">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="skel h-[76px]" />
        ))}
      </div>
    </div>
  );
}
/** While a whole screen loads: its ink cover and its pages, so nothing jumps when they arrive. */
export function PageLoading() {
  const { t } = useLang();
  return (
    <div role="status" className="desk">
      <span className="sr-only">{t("Opening the book")}</span>
      <Cover top>
        <div className="py-10 md:py-16">
          <div className="skel h-10 w-[70%] max-w-[520px] md:h-16" />
          <div className="skel mt-4 h-10 w-[45%] max-w-[340px] md:h-16" />
          <div className="skel mt-6 h-4 w-[60%] max-w-[420px]" />
        </div>
      </Cover>
      <div className="mx-auto mt-5 grid max-w-[1240px] gap-3 md:mt-8">
        {[0, 1, 2].map((i) => (
          <div key={i} className="skel h-[92px]" />
        ))}
      </div>
    </div>
  );
}
export function Failed({ error, retry }: { error: ApiError; retry?: () => void }) {
  const { t } = useLang();
  const offline = error.code === "OFFLINE";
  return (
    <div role="alert" className="mx-auto max-w-[640px] border-ink border-t-2 py-6">
      <span className="grid size-10 place-items-center rounded-[10px] bg-hot-tint text-hot">
        <Icon name={offline ? "x" : "alert"} />
      </span>
      <h2 className="mt-3 text-[18px]">{offline ? t("You're offline") : t("That didn't work")}</h2>
      <p className="mt-1 text-[15px] text-ink-2">
        {offline ? t("Your circles are safe. Try again when you're back.") : t(error.message)}
      </p>
      {error.requestId && (
        <p className="type mt-2 text-[12.5px] text-muted">
          {t("Reference")}: {error.requestId}
        </p>
      )}
      {retry && (
        <Button kind="line" className="mt-3" onClick={retry}>
          {t("Try again")}
        </Button>
      )}
    </div>
  );
}
/** A query's loading and error states, then its content. A reload keeps the old content on screen. */
export function Loaded<T>({
  query,
  children,
  whole,
}: { query: Query<T>; children: (data: T) => ReactNode; whole?: boolean }) {
  if (query.data) return <>{children(query.data)}</>;
  if (query.error) return <Failed error={query.error} retry={() => void query.reload()} />;
  return whole ? <PageLoading /> : <Loading />;
}

/** The result of an action, said out loud to a screen reader too. */
export const Notice = ({ tone = "good", children }: { tone?: "good" | "hot"; children: ReactNode }) => (
  <p role={tone === "hot" ? "alert" : "status"} className={`text-[14px] ${tone === "hot" ? "text-hot" : "text-good"}`}>
    {children}
  </p>
);
export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong");

/** A panel over the page. Esc closes it, and focus goes in and comes back. */
export function Dialog({
  label,
  onClose,
  children,
  className = "",
  panelClass = "",
  panelStyle,
  closeOnBackdrop,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  panelClass?: string;
  panelStyle?: CSSProperties;
  closeOnBackdrop?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab" || !panel.current) return;
      const items = panel.current.querySelectorAll<HTMLElement>(
        "a[href],button:not(:disabled),input:not(:disabled),select,textarea",
      );
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      before?.focus();
    };
  }, [onClose]);
  return (
    <div
      className={`fixed inset-0 z-50 ${className}`}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onMouseDown={closeOnBackdrop ? (e) => e.target === e.currentTarget && onClose() : undefined}
    >
      <div ref={panel} tabIndex={-1} style={panelStyle} className={`outline-none ${panelClass}`}>
        {children}
      </div>
    </div>
  );
}
