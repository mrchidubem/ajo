import type { ButtonHTMLAttributes, CSSProperties, InputHTMLAttributes, ReactNode } from "react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";
import { ApiError, api } from "../lib/api";
import { useLang } from "../lib/lang";
import { toggleTheme, useIsDark } from "../lib/theme";
import type { Query } from "../lib/use-query";

/** Retained as a zero-cost no-op so existing root mounts stay clean without blotchy paper filters. */
export const InkFilter = () => null;

const STAMP_SIZE = {
  s: "px-2 py-0.5 text-[11px]",
  m: "px-2.5 py-1 text-[12px]",
  l: "px-3 py-1.5 text-[13px]",
  wide: "px-3 py-1.5 text-[13px]",
};

const NEGATIVE_STAMPS = new Set(["NOT GENUINE", "BROKEN"]);

/** Upright, precision enterprise verification badge (zero tilt, zero paper blotches). */
export const Stamp = ({
  children = "PAID",
  size = "s",
}: { children?: ReactNode; size?: keyof typeof STAMP_SIZE; r?: number; land?: boolean }) => {
  const raw = typeof children === "string" ? children.trim().toUpperCase() : "";
  const negative = NEGATIVE_STAMPS.has(raw) || raw.includes("NOT ") || raw.includes("BROKEN");
  return (
    <span className={`stamp ${negative ? "text-hot" : "text-good"} ${STAMP_SIZE[size]}`}>
      <svg
        viewBox="0 0 16 16"
        width={size === "s" ? 11 : 13}
        height={size === "s" ? 11 : 13}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        className="shrink-0"
      >
        {negative ? <path d="M4 4l8 8M12 4l-8 8" /> : <path d="M3 8.5l3.2 3.2L13 4.8" />}
      </svg>
      {raw ? raw.charAt(0) + raw.slice(1).toLowerCase() : children}
    </span>
  );
};
export const stampLean = (_i: number) => 0;

/** The landing page's ring, exactly as approved there. The signature: a geometric ring made of the members' names. Paid names are solid; unpaid names are outlined. */
export function NameRingClassic({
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
  const ink = light ? "#ffffff" : "var(--color-ink)";
  const accent = light ? "#9db8ff" : "var(--color-hot)";
  return (
    <div style={{ width: "100%", maxWidth: size, aspectRatio: "1 / 1" }} className="relative mx-auto">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="block size-full overflow-visible">
        <defs>
          <path id={id} d={`M ${size / 2} ${size / 2 - r} a ${r} ${r} 0 1 1 -0.01 0`} fill="none" />
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r - font * 0.5}
          fill="none"
          stroke={ink}
          strokeWidth={1.6}
          opacity={0.3}
        />
        <g className="turning">
          {names.map((n, i) => {
            const out = unpaid.includes(i);
            return (
              <text
                key={i}
                style={{ fontSize: font, fontWeight: 760, fontStretch: "120%", letterSpacing: "0.015em" }}
                className="name-seg"
                fill={out ? "transparent" : ink}
                stroke={out ? accent : "none"}
                strokeWidth={out ? 1.5 : 0}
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
                r={size * 0.007}
                fill={ink}
                opacity={0.55}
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

/** The signature: the circle is its members. One segment per member (ink when paid, red when not), and each
 * name beside its segment, in normal case, red until that member has paid. */
export function NameRing({
  names,
  unpaid = [],
  size = 600,
  light,
  children,
  label,
  open = [],
}: {
  names: string[];
  unpaid?: number[];
  open?: number[];
  size?: number;
  light?: boolean;
  children?: ReactNode;
  label: string;
}) {
  const seats = Math.max(1, names.length);
  const font = size * 0.045;
  const edge = size * 0.02;
  const wide = (text: string, f: number) => text.length * f * 0.56;
  const shortName = (n: string) => {
    const parts = n.trim().split(/\s+/);
    return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]?.[0] ?? ""}.` : n;
  };
  // long names get more room: the ring draws in (never below 32% of the square) so the names beside it fit
  const need = Math.max(0, ...names.map((n) => wide(n, font)));
  const textR = Math.min(size * 0.4, Math.max(size * 0.32, size / 2 - edge - need - size * 0.01));
  const ring = textR - size * 0.06;
  const ink = light ? "#ffffff" : "var(--color-ink)";
  const quiet = light ? "rgb(255 255 255 / 0.72)" : "var(--color-ink-2)";
  const accent = light ? "#9db8ff" : "var(--color-hot)";
  const track = light ? "rgb(255 255 255 / 0.16)" : "var(--color-line)";
  const step = (2 * Math.PI) / seats;
  const gap = Math.min(0.08, step * 0.18);
  const at = (rr: number, angle: number) => [size / 2 + rr * Math.cos(angle), size / 2 + rr * Math.sin(angle)] as const;
  // a name always fits the room beside its segment, inside the ring's own square: the full name, then
  // "Joseph C." (a little smaller if need be), then the first name, then cut with an ellipsis (the full name stays in its title)
  const fit = (n: string, room: number) => {
    const short = shortName(n);
    const first = n.trim().split(/\s+/)[0] ?? n;
    const fits = (text: string, f: number) => wide(text, f) <= room + 0.5;
    const small = size * 0.03;
    const sized = (text: string) => Math.min(font, Math.max(small, room / (text.length * 0.56)));
    // "Joseph O." (even a little smaller) comes before a bare first name, so two Josephs stay apart
    for (const text of [n, short]) if (fits(text, font)) return { text, f: font };
    if (fits(short, sized(short))) return { text: short, f: sized(short) };
    if (fits(first, sized(first))) return { text: first, f: sized(first) };
    return { text: `${first.slice(0, Math.max(3, Math.floor(room / (small * 0.56)) - 1))}…`, f: small };
  };
  // each name sits upright beside the middle of its own segment, like a label on a chart
  const labels = names.map((n, i) => {
    const mid = (i + 0.5) * step - Math.PI / 2;
    const [x, y] = at(textR, mid);
    const side = Math.cos(mid);
    const room = side > 0.3 ? size - x - edge : side < -0.3 ? x - edge : 2 * Math.min(x, size - x) - edge * 2;
    return { n, x, y, side, room, shown: fit(n, room) };
  });
  // two labels that came out the same ("Joseph O." twice) take every initial instead: "Joseph C.O."
  for (const l of labels) {
    if (l.shown.text === l.n || labels.filter((o) => o.shown.text === l.shown.text).length < 2) continue;
    const parts = l.n.trim().split(/\s+/);
    const text = `${parts[0]} ${parts
      .slice(1)
      .map((w) => `${w[0] ?? ""}.`)
      .join("")}`;
    l.shown = { text, f: Math.max(size * 0.026, Math.min(font, l.room / (text.length * 0.56))) };
  }
  return (
    <div style={{ width: "100%", maxWidth: size, aspectRatio: "1 / 1" }} className="relative mx-auto">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="block size-full">
        <circle cx={size / 2} cy={size / 2} r={ring} fill="none" stroke={track} strokeWidth={size * 0.022} />
        {names.map((_, i) => {
          const from = i * step - Math.PI / 2 + gap / 2;
          const to = (i + 1) * step - Math.PI / 2 - gap / 2;
          const [x0, y0] = at(ring, from);
          const [x1, y1] = at(ring, to);
          const out = unpaid.includes(i);
          return (
            <path
              key={`seg-${i}`}
              d={`M${x0.toFixed(2)} ${y0.toFixed(2)}A${ring} ${ring} 0 ${to - from > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`}
              fill="none"
              stroke={open.includes(i) ? track : out ? accent : ink}
              strokeWidth={size * 0.022}
              strokeLinecap="round"
            />
          );
        })}
        {labels.map(({ n, x, y, side, shown }, i) => {
          return (
            <text
              key={`name-${i}`}
              x={x.toFixed(1)}
              y={y.toFixed(1)}
              dominantBaseline="middle"
              textAnchor={side > 0.3 ? "start" : side < -0.3 ? "end" : "middle"}
              style={{ fontSize: shown.f, fontWeight: 550 }}
              fill={open.includes(i) ? "var(--color-muted)" : unpaid.includes(i) ? accent : quiet}
            >
              <title>{n}</title>
              {shown.text}
            </text>
          );
        })}
      </svg>
      {children && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center text-center"
          style={{ paddingInline: `${(50 - (ring / size) * 80).toFixed(1)}%` }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

type BtnKind = "hot" | "ink" | "line" | "ghost" | "glass";
type BtnSize = "s" | "m" | "l";
const btnClass = (kind: BtnKind = "ink", size: BtnSize = "m") =>
  `inline-flex items-center justify-center gap-1.5 rounded-[12px] font-semibold whitespace-nowrap select-none transition-colors duration-150 active:scale-[0.99] disabled:pointer-events-none disabled:opacity-50 ${
    { s: "min-h-9 px-3.5 text-[13px]", m: "min-h-11 px-5 text-[14px]", l: "min-h-12 px-6 text-[15px]" }[size]
  } ${
    {
      hot: "btn-hot",
      ink: "btn-ink",
      line: "btn-line border border-line bg-white text-ink hover:border-ink/30 hover:bg-sunk",
      ghost: "text-ink-2 hover:bg-sunk hover:text-ink",
      glass: "vault-pill",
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
  <Link
    to={to}
    className="inline-flex min-h-7 items-center gap-1 font-semibold text-[13px] text-hot underline-offset-4 transition-colors hover:text-hot-2 hover:underline"
  >
    {children}
  </Link>
);

const MASK_KEY = "ajo-mask-amounts";
const maskSubs = new Set<() => void>();
const readMasked = () => {
  try {
    return localStorage.getItem(MASK_KEY) === "1";
  } catch {
    return false;
  }
};
export function useAmountsHidden() {
  return useSyncExternalStore(
    (cb) => {
      maskSubs.add(cb);
      return () => maskSubs.delete(cb);
    },
    readMasked,
    () => false,
  );
}
export function toggleAmountsHidden() {
  const next = !readMasked();
  try {
    localStorage.setItem(MASK_KEY, next ? "1" : "0");
  } catch {}
  for (const fn of maskSubs) fn();
}

/** Moniepoint / FirstBank balance-privacy eye toggle. */
export function MaskToggle({ onVault = false }: { onVault?: boolean }) {
  const { t } = useLang();
  const hidden = useAmountsHidden();
  return (
    <button
      type="button"
      onClick={toggleAmountsHidden}
      aria-label={hidden ? t("Show") : t("Hide")}
      aria-pressed={hidden}
      title={hidden ? t("Show") : t("Hide")}
      className={
        onVault
          ? "inline-grid size-7 shrink-0 place-items-center rounded-[6px] bg-white/10 text-white/85 transition-colors hover:bg-white/20 hover:text-white"
          : "inline-grid size-7 shrink-0 place-items-center rounded-[6px] border border-line bg-sunk text-ink-2 transition-colors hover:text-ink"
      }
    >
      <Icon name={hidden ? "eyeOff" : "eye"} size={14} />
    </button>
  );
}

/** 1-click calm Light / Dark theme toggle for top navigation and auth bars. */
export function ThemeToggle() {
  const { t } = useLang();
  const isDark = useIsDark();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={t("Appearance")}
      aria-pressed={isDark}
      title={t("Appearance")}
      className="grid size-9 shrink-0 place-items-center rounded-[6px] text-ink-2 transition-colors hover:bg-sunk hover:text-ink"
    >
      <Icon name={isDark ? "sun" : "moon"} size={17} />
    </button>
  );
}

/** Calm dual-theme executive header stage across the top of a screen. */
export const Cover = ({
  children,
  top,
  className = "",
}: { children: ReactNode; top?: boolean; className?: string }) => (
  <div className={`cover -mx-4 overflow-x-clip md:-mx-10 ${top ? "-mt-6 md:-mt-8" : ""} ${className}`}>
    <div className="relative mx-auto max-w-[1240px] px-4 md:px-10">{children}</div>
  </div>
);

/** Enterprise panel with an optional structured header strip. */
export const Paper = ({
  title,
  right,
  children,
  className = "",
}: { title?: string; right?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`paper ${className}`}>
    {title && (
      <div className="paper-head flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 md:px-5">
        <h2 className="font-semibold text-[14px] tracking-[-0.01em]">{title}</h2>
        {right}
      </div>
    )}
    {children}
  </section>
);

export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <section className={`paper px-4 md:px-5 ${className}`}>{children}</section>
);
export const CardHead = ({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) => (
  <div className="paper-head -mx-4 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 md:-mx-5 md:px-5">
    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
      <h2 className="font-semibold text-[14px] tracking-[-0.01em]">{title}</h2>
      {sub && <p className="text-[12.5px] text-muted">{sub}</p>}
    </div>
    {right}
  </div>
);

const TONES = {
  good: "text-good",
  hot: "text-hot",
  danger: "text-danger",
  warn: "text-warn",
  none: "text-ink-2",
  ink: "text-ink",
};

/** Ajo's soft 3D pictures, in Ajo blue (3dicons, CC0). Decorative: the words beside them carry the meaning.
 * Loaded straight away: they are a few KB each and many sit on the first screen. */
export const ART = [
  "boy",
  "calculator",
  "calendar",
  "card",
  "chat",
  "chat-bubble",
  "clock",
  "coin",
  "gift",
  "girl",
  "lock",
  "medal",
  "megaphone",
  "mobile",
  "money-bag",
  "notify-heart",
  "plus",
  "rocket",
  "shield",
  "star",
  "target",
  "tick",
  "trophy",
  "wallet",
] as const;
export type ArtName = (typeof ART)[number];
export const Art = ({ name, size = 64, className = "" }: { name: ArtName; size?: number; className?: string }) => (
  <img
    src={`/img/3d/${name}-240.webp`}
    srcSet={`/img/3d/${name}-96.webp 96w, /img/3d/${name}-240.webp 240w, /img/3d/${name}-400.webp 400w`}
    sizes={`${size}px`}
    width={size}
    height={size}
    alt=""
    aria-hidden
    decoding="async"
    draggable={false}
    className={`art ${className}`}
  />
);
/** An empty list, said kindly: a soft picture and a line of words. */
export const Empty = ({ art, children }: { art: ArtName; children: ReactNode }) => (
  <div className="grid place-items-center gap-3 px-6 py-10 text-center">
    <Art name={art} size={80} />
    <p className="max-w-[34ch] text-[15px] text-ink-2 leading-relaxed">{children}</p>
  </div>
);
/** The line icons that have a 3D picture to stand in for them in stat cards and tiles. */
export const ICON_ART: Record<string, ArtName> = {
  wallet: "wallet",
  calendar: "calendar",
  bank: "money-bag",
  card: "card",
  check: "tick",
  up: "rocket",
  ring: "boy",
  plus: "plus",
  bell: "notify-heart",
  alert: "megaphone",
  lock: "lock",
  shield: "shield",
};
export const Badge = ({ tone = "none", children }: { tone?: keyof typeof TONES; children: ReactNode }) => (
  <span className={`pill-badge ${TONES[tone]}`}>
    <span aria-hidden className="size-1.5 rounded-full bg-current" />
    {children}
  </span>
);

/** Soft, steady colours for initials (never green or orange): the same name always gets the same soft colour. */
const WARMTH = [
  "bg-[#e6edfd] text-[#1a3a8f]",
  "bg-[#e0f2fe] text-[#075985]",
  "bg-[#ede9fe] text-[#5b21b6]",
  "bg-[#fef3c7] text-[#92400e]",
  "bg-[#fce7f3] text-[#9d174d]",
  "bg-[#e0e7ff] text-[#3730a3]",
];
const warmth = (name: string) => {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return WARMTH[h % WARMTH.length];
};

/** Upright, level enterprise member avatar (zero paper rotation). */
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
  if (photo) {
    return (
      <img
        src={photo}
        alt=""
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="shrink-0 rounded-full border border-line object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.38)),
      }}
      className={`grid shrink-0 place-items-center rounded-full font-semibold tracking-tight ${warmth(name)}`}
    >
      {initials}
    </span>
  );
};

export const Stat = ({
  label,
  value,
  note,
  hot,
  icon,
}: {
  label: string;
  value: string;
  note?: string;
  hot?: boolean;
  tone?: string;
  icon?: keyof typeof ICONS;
}) => (
  <div className="min-w-0">
    <div className="flex items-center justify-between gap-2">
      <p className="tiny-caps text-muted">{label}</p>
      {icon &&
        (ICON_ART[icon] ? (
          <Art name={ICON_ART[icon]} size={36} className="-my-1.5" />
        ) : (
          <span aria-hidden className="shrink-0 text-muted">
            <Icon name={icon} size={16} />
          </span>
        ))}
    </div>
    <p
      className={`display mt-1.5 whitespace-nowrap ${value.length > 9 ? "text-[16px]" : "text-[18px]"} sm:text-[20px] md:text-[23px] ${hot ? "text-hot" : ""}`}
    >
      {value}
    </p>
    {note && <p className="mt-1 line-clamp-2 text-[12px] text-muted md:text-[12.5px]">{note}</p>}
  </div>
);

const fieldBase =
  "block min-h-12 w-full rounded-[12px] border border-line bg-white px-4 text-[16px] shadow-[0_1px_2px_rgb(15_23_42/0.04)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted/70 hover:border-ink/25 focus:border-hot focus:shadow-[0_0_0_4px_rgb(31_79_216/0.12)] disabled:bg-sunk disabled:text-muted md:text-[15px]";
export const fieldClass = `mt-1 ${fieldBase}`;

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
      <label htmlFor={fid} className="font-medium text-[12.5px] text-ink-2">
        {label}
      </label>
      <div className="relative mt-1">
        {prefix && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[14px] text-muted"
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
          className={`${fieldBase} ${prefix ? "pl-7" : ""} ${secret ? "pr-[64px]" : ""} ${error ? "border-hot focus:border-hot focus:shadow-[0_0_0_2px_rgb(201_50_15/0.14)]" : ""}`}
        />
        {secret && (
          <button
            type="button"
            onClick={() => setShown(!shown)}
            className="absolute top-1/2 right-1.5 min-h-7 -translate-y-1/2 rounded-[4px] px-2 font-medium text-[12px] text-muted transition-colors hover:bg-sunk hover:text-ink"
          >
            {shown ? t("Hide") : t("Show")}
          </button>
        )}
      </div>
      {(error || hint) && (
        <p id={note} className={`mt-1 text-[12.5px] leading-snug ${error ? "text-hot" : "text-muted"}`}>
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
      className="group grid min-h-9 shrink-0 cursor-pointer place-items-center disabled:opacity-50"
    >
      <span
        className={`switch relative block h-[22px] w-[40px] rounded-full transition-colors duration-200 ${on ? "switch-on bg-ink" : "bg-ink/20"}`}
      >
        <span
          className={`absolute top-[2px] left-[2px] block size-[18px] rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.2)] transition-transform duration-200 ease-[cubic-bezier(0.3,1.2,0.5,1)] ${on ? "translate-x-[18px]" : ""}`}
        />
      </span>
    </button>
  );
}

export const Page = ({
  title,
  sub,
  right,
  art,
  children,
}: { title: string; sub?: string; right?: ReactNode; art?: ArtName; children: ReactNode }) => (
  <div className="rise desk">
    <Cover top className="page-cover">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 pb-3.5 md:items-end md:py-6">
        <div className="flex min-w-0 items-center gap-3">
          {art && !sub && <Art name={art} size={44} className="-my-2" />}
          <div className="min-w-0">
            <h1 className="display text-[19px] md:text-[25px]">{title}</h1>
            {sub && !art && (
              <p className="mt-0.5 max-w-[64ch] text-[12.5px] text-muted md:mt-1 md:text-[14px] md:text-ink-2">{sub}</p>
            )}
          </div>
        </div>
        {right && !(art && sub) && <div className="flex flex-wrap items-center gap-2">{right}</div>}
      </div>
    </Cover>
    {art && sub && (
      <div className="mx-auto mt-3 max-w-[1240px] md:mt-6">
        <div className="brand-banner flex-wrap sm:flex-nowrap">
          <Art name={art} size={72} className="-my-1" />
          <p className="min-w-0 flex-1 basis-[180px] font-medium text-[14.5px] text-ink md:text-[16px]">{sub}</p>
          {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
        </div>
      </div>
    )}
    <div className="mx-auto mt-3 max-w-[1240px] md:mt-6">{children}</div>
  </div>
);

export const Scroll = ({ children }: { children: ReactNode }) => <div className="ledger-scroll">{children}</div>;
export const th = "px-4 py-2 text-left tiny-caps font-semibold whitespace-nowrap text-muted first:pl-0 last:pr-0";
export const td = "px-4 py-2.5 align-middle first:pl-0 last:pr-0";

import { ICON_MODE, ICON_SVG, ICON_VIEWBOX } from "./icon-set";

// the names Ajo uses; each is drawn from the designed icon set in icon-set.ts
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
  sun: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z",
  shield: "M12 3l7 3v5c0 5-3.2 8.5-7 10-3.8-1.5-7-5-7-10V6l7-3Z",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  eyeOff:
    "M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10.5 10.5 0 0 1 12 5c6.4 0 10 7 10 7a18 18 0 0 1-4 4.9M6.2 6.2C3.6 8 2 12 2 12s3.6 7 10 7c1.6 0 3-.4 4.3-1",
  speaker: "M11 5 6 9H3v6h3l5 4V5ZM15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12",
  wallet: "M3 7h15a3 3 0 0 1 3 3v8H3zM16 13h2",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 12h.01",
};
export const Icon = ({
  name,
  size = 17,
  className = "",
}: { name: keyof typeof ICONS; size?: number; className?: string }) => (
  <svg
    viewBox={ICON_VIEWBOX}
    width={size}
    height={size}
    fill={ICON_MODE === "fill" ? "currentColor" : "none"}
    stroke={ICON_MODE === "stroke" ? "currentColor" : "none"}
    strokeWidth={ICON_MODE === "stroke" ? 1.75 : undefined}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
    className={`shrink-0 ${className}`}
    // biome-ignore lint/security/noDangerouslySetInnerHtml: the icon set is our own static file
    dangerouslySetInnerHTML={{ __html: ICON_SVG[name] ?? "" }}
  />
);

export const Spinner = () => (
  <span aria-hidden className="size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" />
);

/** One placeholder row, shaped like a real list row: a round mark, a name and a line, an amount and a badge. */
const SkelRow = ({ i }: { i: number }) => (
  <li className="grid grid-cols-[38px_minmax(0,1fr)_auto] items-center gap-3 border-line border-b px-4 py-3.5 last:border-b-0 md:px-5">
    <span className="skel size-9 rounded-full" />
    <span className="grid gap-2">
      <span className="skel h-3.5" style={{ width: `${[46, 62, 38, 54][i % 4]}%` }} />
      <span className="skel h-3" style={{ width: `${[70, 52, 64, 44][i % 4]}%` }} />
    </span>
    <span className="grid justify-items-end gap-2">
      <span className="skel h-3.5 w-16" />
      <span className="skel h-4 w-12 rounded-[5px]" />
    </span>
  </li>
);

export function Loading({ rows = 3 }: { rows?: number }) {
  const { t } = useLang();
  return (
    <div role="status" className="skel-wait mx-auto max-w-[1240px]">
      <span className="sr-only">{t("Opening the book")}</span>
      <ul className="paper overflow-hidden">
        {Array.from({ length: rows }, (_, i) => (
          <SkelRow key={i} i={i} />
        ))}
      </ul>
    </div>
  );
}
export function PageLoading() {
  const { t } = useLang();
  return (
    <div role="status" className="skel-wait desk">
      <span className="sr-only">{t("Opening the book")}</span>
      <div className="mx-auto max-w-[1240px] md:pt-7">
        <div className="skel mb-4 hidden h-7 w-[46%] max-w-[420px] md:block" />
        <div className="grid gap-3 md:gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <div className="skel h-[168px] rounded-[16px] md:h-[204px]" />
          <div className="skel hidden h-[204px] rounded-[12px] lg:block" />
        </div>
        <div className="mt-3 grid grid-cols-4 gap-2 md:mt-4 md:gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skel h-[76px] rounded-[14px] md:h-[68px]" />
          ))}
        </div>
        <ul className="paper mt-5 overflow-hidden md:mt-6">
          {[0, 1, 2].map((i) => (
            <SkelRow key={i} i={i} />
          ))}
        </ul>
      </div>
    </div>
  );
}
export function Failed({ error, retry }: { error: ApiError; retry?: () => void }) {
  const { t } = useLang();
  const offline = error.code === "OFFLINE";
  return (
    <div role="alert" className="paper mx-auto max-w-[560px] p-5">
      <span className="grid size-10 place-items-center rounded-[12px] bg-hot-tint text-hot">
        <Icon name={offline ? "x" : "alert"} size={16} />
      </span>
      <h2 className="mt-3 font-semibold text-[16px]">{offline ? t("You're offline") : t("That didn't work")}</h2>
      <p className="mt-1 text-[14px] text-ink-2">
        {offline ? t("Your circles are safe. Try again when you're back.") : t(error.message)}
      </p>
      {error.requestId && (
        <p className="mt-2 font-mono text-[12px] text-muted">
          {t("Reference")}: {error.requestId}
        </p>
      )}
      {retry && (
        <Button kind="line" size="s" className="mt-3" onClick={retry}>
          {t("Try again")}
        </Button>
      )}
    </div>
  );
}
export function Loaded<T>({
  query,
  children,
  whole,
}: { query: Query<T>; children: (data: T) => ReactNode; whole?: boolean }) {
  if (query.data) return <>{children(query.data)}</>;
  if (query.error) return <Failed error={query.error} retry={() => void query.reload()} />;
  return whole ? <PageLoading /> : <Loading />;
}

export const Notice = ({ tone = "good", children }: { tone?: "good" | "hot"; children: ReactNode }) => (
  <p
    role={tone === "hot" ? "alert" : "status"}
    className={`text-[13.5px] ${tone === "hot" ? "text-hot" : "text-good"}`}
  >
    {children}
  </p>
);
export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : "Something went wrong");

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
