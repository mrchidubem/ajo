import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";
import { Link } from "react-router-dom";

export const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG")}`;

export type SegState = "paid" | "receiver" | "due" | "late" | "later";
const segColor: Record<SegState, string> = { paid: "#111112", receiver: "#111112", due: "#e2e2de", late: "#c9320f", later: "#e2e2de" };

/** The signature: one segment per member. Dark when paid, pale when due, vermilion when it needs you. */
export function Ring({ segs, size = 40, weight, hotIndex, label, children }: { segs: SegState[]; size?: number; weight?: number; hotIndex?: number; label: string; children?: ReactNode }) {
  const w = weight ?? Math.max(4, size * 0.11);
  const r = (size - w) / 2;
  const c = 2 * Math.PI * r;
  const gap = Math.min(c / segs.length / 3, Math.max(1.6, size * 0.012));
  const len = c / segs.length - gap;
  return (
    <div style={{ width: size, height: size }} className="relative shrink-0">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="block">
        {segs.map((s, i) => (
          <circle key={i} className="seg" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={w} stroke={i === hotIndex ? "#c9320f" : segColor[s]} strokeDasharray={`${len} ${c - len}`} transform={`rotate(${-90 + (i * 360) / segs.length + ((gap / 2) / c) * 360} ${size / 2} ${size / 2})`} />
        ))}
      </svg>
      {children && <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>}
    </div>
  );
}

type Btn = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "hot" | "ink" | "line" | "ghost"; size?: "s" | "m" | "l" };
const btnClass = (kind: Btn["kind"] = "ink", size: Btn["size"] = "m") =>
  `inline-flex items-center justify-center gap-2 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50 ${{ s: "min-h-9 px-3 text-[13px]", m: "min-h-10 px-4 text-[14px]", l: "min-h-12 px-5 text-[15px]" }[size]} ${{ hot: "bg-hot text-white hover:bg-hot-2", ink: "bg-ink text-white hover:bg-ink-2", line: "border border-line-2 bg-card text-ink hover:bg-sunk", ghost: "text-ink-2 hover:bg-sunk" }[kind]}`;
export const Button = ({ kind, size, className = "", ...p }: Btn) => <button type="button" {...p} className={`${btnClass(kind, size)} ${className}`} />;
export const LinkButton = ({ to, kind, size, children, className = "" }: { to: string; kind?: Btn["kind"]; size?: Btn["size"]; children: ReactNode; className?: string }) => <Link to={to} className={`${btnClass(kind, size)} ${className}`}>{children}</Link>;

export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => <div className={`rounded-xl border border-line bg-card ${className}`}>{children}</div>;
export const CardHead = ({ title, sub, right }: { title: string; sub?: string; right?: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 md:px-5">
    <div><h2 className="text-[14px]">{title}</h2>{sub && <p className="text-[12.5px] text-muted">{sub}</p>}</div>
    {right}
  </div>
);

const tones = { good: "bg-good-tint text-good", hot: "bg-hot-tint text-hot-2", warn: "bg-warn-tint text-warn", none: "bg-sunk text-ink-2", ink: "bg-ink text-white" };
export const Badge = ({ tone = "none", children }: { tone?: keyof typeof tones; children: ReactNode }) => <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-medium whitespace-nowrap ${tones[tone]}`}>{children}</span>;

export const Avatar = ({ name, size = 28 }: { name: string; size?: number }) => {
  const initials = name.split(" ").map((x) => x[0]).slice(0, 2).join("");
  return <span aria-hidden style={{ width: size, height: size, fontSize: size * 0.38 }} className="grid shrink-0 place-items-center rounded-full bg-sunk font-medium text-ink-2 ring-1 ring-line">{initials}</span>;
};

export const Stat = ({ label, value, note, hot }: { label: string; value: string; note?: string; hot?: boolean }) => (
  <div className="min-w-0">
    <p className="text-[12.5px] text-muted">{label}</p>
    <p className={`num mt-1 text-[24px] leading-tight font-medium tracking-[-0.025em] md:text-[28px] ${hot ? "text-hot" : ""}`}>{value}</p>
    {note && <p className="mt-0.5 text-[12.5px] text-muted">{note}</p>}
  </div>
);

export function Field({ label, hint, error, id, ...p }: { label: string; hint?: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const fid = id ?? `f-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <div>
      <label htmlFor={fid} className="text-[13px] font-medium">{label}</label>
      <input id={fid} {...p} aria-invalid={!!error || undefined} className={`mt-1.5 block min-h-11 w-full rounded-lg border bg-card px-3 text-[15px] outline-none focus:border-ink md:min-h-10 md:text-[14px] ${error ? "border-hot" : "border-line-2"}`} />
      {(error || hint) && <p className={`mt-1 text-[12.5px] ${error ? "text-hot" : "text-muted"}`}>{error ?? hint}</p>}
    </div>
  );
}

export const Page = ({ title, sub, right, children }: { title: string; sub?: string; right?: ReactNode; children: ReactNode }) => (
  <div className="rise mx-auto max-w-[1160px]">
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 md:mb-6">
      <div className="min-w-0"><h1 className="text-[24px] leading-tight md:text-[28px]">{title}</h1>{sub && <p className="mt-1 text-[14px] text-muted">{sub}</p>}</div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
    {children}
  </div>
);

const paths: Record<string, string> = {
  home: "M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z",
  ring: "M12 3a9 9 0 109 9M12 3v4M21 12h-4",
  card: "M3 6h18v12H3zM3 10h18",
  list: "M4 6h16M4 12h16M4 18h10",
  bell: "M6 16V11a6 6 0 1112 0v5l2 2H4zM10 21h4",
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-1-3-2 .4-1.5-1.5L17 5l-3-1-1 2h-2L10 4 7 5l.5 2L6 8.400 4 8l-1 3 2 1v1l-2 1 1 3 2-.4 1.500 1.500L7 20l3 1 1-2h2l1 2 3-1-.5-2 1.500-1.500 2 .4 1-3-2-1z",
  shield: "M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-4.500-4.500",
  plus: "M12 5v14M5 12h14",
  check: "M5 12.500l4.500 4.500L19 7.500",
  x: "M6 6l12 12M18 6L6 18",
  down: "M12 4v12M6 11l6 6 6-6M5 21h14",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  arrow: "M5 12h14M13 6l6 6-6 6",
  up: "M12 19V5M6 11l6-6 6 6",
  dn: "M12 5v14M6 13l6 6 6-6",
  lock: "M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 017 0v3",
  alert: "M12 4l9 16H3zM12 10v4M12 17.500v.1",
  bank: "M3 10l9-6 9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 21h18",
};
export const Icon = ({ name, size = 18, className = "" }: { name: string; size?: number; className?: string }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`shrink-0 ${className}`}><path d={paths[name]} /></svg>
);
