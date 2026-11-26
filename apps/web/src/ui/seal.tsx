import { type ReactNode, useMemo } from "react";
import { useIsDark } from "../lib/theme";

// Deterministic geometric security seal drawn from each circle's id.
// Adapts natively to both Calm Light Theme and Calm Dark Theme with a subtle vermilion accent ring.

const hash = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

function band(lines: number, steps: number, wave: (t: number, shift: number) => number) {
  let d = "";
  for (let j = 0; j < lines; j++) {
    const shift = (j / lines) * 2 * Math.PI;
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * 2 * Math.PI;
      const r = wave(t, shift);
      d += `${i ? "L" : "M"}${(300 + r * Math.cos(t)).toFixed(1)} ${(300 + r * Math.sin(t)).toFixed(1)}`;
    }
  }
  return d;
}

type Shape = "fine" | "small" | "ring";
const SHAPES: Record<Shape, { centre: number; swing: number; rule: number; edge: number; width: number }> = {
  fine: { centre: 240, swing: 30, rule: 196, edge: 288, width: 0.7 },
  small: { centre: 216, swing: 44, rule: 150, edge: 286, width: 3 },
  ring: { centre: 190, swing: 18, rule: 160, edge: 284, width: 0.7 },
};

function sealImage(seed: string, color: string, shape: Shape, accent?: string) {
  const h = hash(seed);
  const petals = 6 + (h % 8);
  const ripple = petals * (2 + ((h >>> 3) % 2));
  const lift = 0.5 + ((h >>> 4) % 20) / 25;
  const reach = 0.85 + ((h >>> 9) % 4) * 0.1;
  const twist = ((h >>> 11) % 60) * (Math.PI / 180);
  const { centre, swing: base, rule, edge: at, width } = SHAPES[shape];
  const swing = base * reach;
  const small = shape === "small";
  const rosette = band(
    small ? 6 : 14 + ((h >>> 17) % 4) * 2,
    small ? 160 : 460,
    (t, s) =>
      centre + swing * Math.sin(petals * (t + twist) + s) + swing * 0.3 * lift * Math.sin(ripple * (t + twist) - s),
  );
  const edge = band(small ? 2 : 4, small ? 140 : 360, (t, s) => at + 7 * Math.sin(petals * 4 * t + s));
  const ticks =
    !small && accent
      ? `<path d="M300 ${300 - rule - 8}v12M300 ${300 + rule - 4}v12M${300 - rule - 8} 300h12M${300 + rule - 4} 300h12" stroke="${accent}" stroke-width="1.8" stroke-opacity="0.88"/>`
      : "";
  const rules = small
    ? `<circle cx="300" cy="300" r="${rule}" stroke-width="5"/>`
    : `<circle cx="300" cy="300" r="${rule}" stroke="${accent ?? color}" stroke-width="${accent ? 1.5 : 1}" stroke-opacity="${accent ? 0.88 : 1}"/><circle cx="300" cy="300" r="${rule - 7}" stroke-width=".6"/>${ticks}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" fill="none" stroke="${color}"><path d="${rosette}" stroke-width="${width}"/><path d="${edge}" stroke-width="${width}"/>${rules}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function Seal({
  seed,
  color,
  accent,
  fine,
  ring,
  className = "",
}: { seed: string; color?: string; accent?: string; fine?: boolean; ring?: boolean; className?: string }) {
  const isDark = useIsDark();
  const shape: Shape = ring ? "ring" : fine ? "fine" : "small";
  const resolvedColor = color ?? (isDark ? "#cbd5e1" : "#334155");
  const src = useMemo(() => sealImage(seed, resolvedColor, shape, accent), [seed, resolvedColor, shape, accent]);
  return <img src={src} alt="" aria-hidden width={600} height={600} decoding="async" className={className} />;
}

const polar = (r: number, a: number) => [50 + r * Math.cos(a), 50 + r * Math.sin(a)] as const;

export function SealMeter({
  seed,
  total,
  done,
  hot,
  hero,
  onVault,
  label,
  className = "size-14",
}: {
  seed: string;
  total: number;
  done: number;
  hot?: number;
  hero?: boolean;
  onVault?: boolean;
  label: string;
  className?: string;
}) {
  const isDark = useIsDark();
  const darkSurface = onVault || isDark;
  const seats = Math.max(total, 1);
  const step = (2 * Math.PI) / seats;
  const gap = Math.min(0.09, step * 0.26);
  const accentColor = darkSurface ? "#ff784f" : "#c9320f";
  const sealColor = onVault
    ? "#e2e8f0"
    : hero
      ? isDark
        ? "#e2e8f0"
        : "#1e293b"
      : hot !== undefined
        ? accentColor
        : isDark
          ? "#e2e8f0"
          : "#0f172a";

  return (
    <span role="img" aria-label={label} className={`relative inline-block shrink-0 ${className}`}>
      <Seal
        seed={seed}
        fine={hero}
        color={sealColor}
        accent={hero ? accentColor : undefined}
        className={`absolute inset-[15%] size-[70%] ${onVault ? "opacity-70" : hero ? (isDark ? "opacity-75" : "opacity-55") : "opacity-75"}`}
      />
      <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full">
        {Array.from({ length: seats }, (_, i) => {
          const from = i * step - Math.PI / 2 + gap / 2;
          const to = (i + 1) * step - Math.PI / 2 - gap / 2;
          const [x0, y0] = polar(45, from);
          const [x1, y1] = polar(45, to);
          const lit = i === hot || i < done;
          const stroke = onVault
            ? i === hot
              ? "#ff6d42"
              : i < done
                ? "#f8fafc"
                : "rgb(255 255 255 / 0.2)"
            : i === hot
              ? "var(--color-hot)"
              : i < done
                ? "var(--color-ink)"
                : "var(--color-line)";
          return (
            <path
              key={i}
              d={`M${x0.toFixed(2)} ${y0.toFixed(2)}A45 45 0 ${to - from > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`}
              fill="none"
              strokeWidth={hero ? 5.5 : 6.5}
              pathLength={1}
              stroke={stroke}
              className={lit ? "meter-arc" : undefined}
              style={lit ? { animationDelay: `${Math.min(i, 12) * 45}ms` } : undefined}
            />
          );
        })}
      </svg>
    </span>
  );
}

/** The ring of names, lying on the circle's geometric security seal. Adapts to Light & Dark themes natively. */
export function SealedRing({
  seed,
  forceLightTheme,
  forceDarkSurface,
  children,
}: { seed: string; forceLightTheme?: boolean; forceDarkSurface?: boolean; children: ReactNode }) {
  const isDark = useIsDark();
  const dark = forceDarkSurface ? true : forceLightTheme ? false : isDark;
  return (
    <div className="relative mx-auto w-full max-w-[min(100%,216px)] [container-type:inline-size] sm:max-w-[244px] lg:max-w-[272px]">
      <Seal
        seed={seed}
        ring
        color={dark ? "#e2e8f0" : "#334155"}
        accent={dark ? "#ff784f" : "#c9320f"}
        className={`seal-in absolute inset-[-4%] size-[108%] max-w-none ${dark ? "opacity-45" : "opacity-35"}`}
      />
      <div className="relative">{children}</div>
    </div>
  );
}
