import { useId } from "react";

/** Ajo's mark: the open ring of a circle with the dot of the member whose turn it is, on deep navy.
 * The same drawing as the app icon, so the website, the app and the phone's home screen agree. */
export const BrandMark = ({ size = 28, className = "" }: { size?: number; className?: string }) => {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden className={`shrink-0 ${className}`}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1a3d94" />
          <stop offset="1" stopColor="#081a45" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id})`} />
      <circle
        cx="16"
        cy="16"
        r="8.2"
        fill="none"
        stroke="#ffffff"
        strokeWidth="4.2"
        strokeDasharray="44.3 7.2"
        transform="rotate(-38 16 16)"
      />
      <circle cx="20.75" cy="9.31" r="2.2" fill="#7ea2ff" />
    </svg>
  );
};

/** While the first screen's code arrives: the mark and a thin moving line, exactly as index.html draws it
 * (its styles live in index.html, so they are there before any code). Shows only after a quarter second. */
export const BootSplash = () => (
  <div id="boot" role="status" aria-label="Ajo is loading">
    <BrandMark size={44} />
    <span className="boot-line" />
  </div>
);

/** The logo: the mark and the word "ajo". */
export const Brand = ({ light, size = 28 }: { light?: boolean; size?: number }) => (
  <span className="inline-flex items-center gap-2">
    <BrandMark size={size} />
    <span
      className={`font-extrabold leading-none tracking-[-0.045em] ${light ? "text-white" : "text-ink"}`}
      style={{ fontSize: size * 0.82 }}
    >
      ajo
    </span>
  </span>
);
