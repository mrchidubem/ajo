import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { ApiError } from "./api";

export const Logo = ({ light = false }: { light?: boolean }) => (
  <span className="inline-flex items-center gap-2">
    <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
      <rect width="32" height="32" rx="9" fill={light ? "#fff" : "#0a5c49"} />
      <circle cx="16" cy="16" r="7" fill="none" stroke={light ? "#0a5c49" : "#fff"} strokeWidth="3" />
    </svg>
    <span className={`text-[19px] font-semibold tracking-[-0.03em] ${light ? "text-white" : ""}`}>Ajo</span>
  </span>
);

export const TestMode = () => (
  <span title="Payments run in Paystack test mode. No real money moves." className="inline-flex items-center gap-1.5 rounded-full bg-warn-tint px-2.5 py-1 text-[12px] font-medium text-warn">
    <span aria-hidden className="size-1.5 rounded-full bg-warn" /> Test mode
  </span>
);

const spinner = <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />;

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; kind?: "primary" | "quiet" | "ghost"; full?: boolean };
/** While busy it cannot be pressed again: no double submits. */
export function Button({ busy, kind = "primary", full, children, className = "", disabled, ...rest }: BtnProps) {
  const look = {
    primary: "bg-brand text-white hover:bg-brand-2 disabled:bg-brand/50",
    quiet: "bg-tile text-ink hover:bg-tile-2 disabled:text-muted",
    ghost: "border border-line-strong text-ink hover:bg-tile disabled:text-muted",
  }[kind];
  return (
    <button {...rest} disabled={disabled || busy} aria-busy={busy || undefined} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2.5 text-[15px] font-medium transition-colors active:scale-[0.99] disabled:cursor-not-allowed ${look} ${full ? "w-full" : ""} ${className}`}>
      {busy && spinner}
      {children}
    </button>
  );
}

type FieldProps = { label: string; error?: string | undefined; hint?: string };
const inputClass = "mt-1.5 block min-h-12 w-full rounded-xl border bg-white px-3.5 py-2.5 text-[16px] outline-none transition-[border-color,box-shadow] focus:border-brand focus:shadow-[0_0_0_3px_rgb(10_92_73/0.14)] aria-invalid:border-bad";
export function Field({ label, error, hint, id, ...rest }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const fid = id ?? `f-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <div>
      <label htmlFor={fid} className="text-[14px] font-medium">{label}</label>
      <input {...rest} id={fid} aria-invalid={!!error || undefined} aria-describedby={error || hint ? `${fid}-note` : undefined} className={`${inputClass} border-line-strong`} />
      {(error || hint) && <p id={`${fid}-note`} className={`mt-1.5 text-[13px] ${error ? "text-bad" : "text-muted"}`}>{error ?? hint}</p>}
    </div>
  );
}
export function Select({ label, error, hint, children, id, ...rest }: FieldProps & SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode }) {
  const fid = id ?? `f-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <div>
      <label htmlFor={fid} className="text-[14px] font-medium">{label}</label>
      <select {...rest} id={fid} aria-invalid={!!error || undefined} className={`${inputClass} border-line-strong`}>{children}</select>
      {(error || hint) && <p className={`mt-1.5 text-[13px] ${error ? "text-bad" : "text-muted"}`}>{error ?? hint}</p>}
    </div>
  );
}

export const Alert = ({ children, tone = "bad" }: { children: ReactNode; tone?: "bad" | "good" | "warn" }) => {
  const look = { bad: "bg-bad-tint text-bad", good: "bg-brand-tint text-brand-ink", warn: "bg-warn-tint text-warn" }[tone];
  return <div role={tone === "bad" ? "alert" : "status"} className={`rounded-xl px-4 py-3 text-[14px] ${look}`}>{children}</div>;
};

const palette = ["#0b6f58", "#2563a8", "#8f4f00", "#7a3fb0", "#b3261e", "#0e7490", "#4d7c0f", "#be185d"];
export const Avatar = ({ name, size = 40 }: { name: string; size?: number }) => {
  const code = [...name].reduce((a, c) => a + c.charCodeAt(0), 0);
  return (
    <span aria-hidden style={{ width: size, height: size, background: palette[code % palette.length], fontSize: size * 0.4 }} className="grid shrink-0 place-items-center rounded-full font-semibold text-white">
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
};

export const StatusPill = ({ status, overdue }: { status: string; overdue?: boolean }) => {
  const s = status === "paid" ? ["Paid", "bg-brand-tint text-brand-ink"] : overdue ? ["Overdue", "bg-bad-tint text-bad"] : status === "pending" ? ["Paying", "bg-warn-tint text-warn"] : ["Due", "bg-tile-2 text-ink-2"];
  return <span className={`rounded-full px-2.5 py-1 text-[12px] font-medium ${s[1]}`}>{s[0]}</span>;
};

export const Skeleton = ({ className = "" }: { className?: string }) => <div aria-hidden className={`skeleton ${className}`} />;

export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");

/** Loads data for a screen, with one retry path and no flash of stale content. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(
      (d) => {
        if (live) {
          setData(d);
          setError(null);
        }
      },
      (e) => {
        if (live) setError(e);
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { data, error, reload: () => setTick((t) => t + 1) };
}
