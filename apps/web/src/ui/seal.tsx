import { useMemo } from "react";

// Every circle's own seal: fine line-work like the security print on a banknote, drawn from the circle's id.
// The same circle always gets the same seal, and two circles almost never match. Vector, so it stays razor sharp at
// any size, and drawn as an image, so the browser paints it once instead of on every frame of a scroll.

const hash = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** One woven band: `lines` waves round a circle, each shifted a little, so they cross like engraving. */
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
// where the woven band sits, out of the seal's 300: "ring" leaves room for the names and the amount
const SHAPES: Record<Shape, { centre: number; swing: number; rule: number; edge: number; width: number }> = {
  fine: { centre: 240, swing: 30, rule: 196, edge: 288, width: 0.7 },
  small: { centre: 216, swing: 44, rule: 150, edge: 286, width: 3 },
  ring: { centre: 190, swing: 18, rule: 160, edge: 284, width: 0.7 },
};

function sealImage(seed: string, color: string, shape: Shape) {
  const h = hash(seed);
  const petals = 7 + (h % 6); // 7 to 12
  const ripple = petals * (2 + ((h >>> 5) % 2)); // twice or three times the petals
  const lift = 0.5 + ((h >>> 9) % 40) / 100; // how strongly the ripple shows
  const { centre, swing, rule, edge: at, width } = SHAPES[shape];
  const small = shape === "small";
  const rosette = band(
    small ? 6 : 18,
    small ? 160 : 420,
    (t, s) => centre + swing * Math.sin(petals * t + s) + swing * 0.3 * lift * Math.sin(ripple * t - s),
  );
  const edge = band(small ? 2 : 4, small ? 140 : 360, (t, s) => at + 7 * Math.sin(petals * 4 * t + s));
  const rules = small
    ? `<circle cx="300" cy="300" r="${rule}" stroke-width="5"/>`
    : `<circle cx="300" cy="300" r="${rule}" stroke-width="1"/><circle cx="300" cy="300" r="${rule - 6}" stroke-width=".5"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" fill="none" stroke="${color}"><path d="${rosette}" stroke-width="${width}"/><path d="${edge}" stroke-width="${width}"/>${rules}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** `fine` for a seal shown large, `ring` for one behind the ring of names, neither for a small one in a list. */
export function Seal({
  seed,
  color = "#ffffff",
  fine,
  ring,
  className = "",
}: { seed: string; color?: string; fine?: boolean; ring?: boolean; className?: string }) {
  const shape: Shape = ring ? "ring" : fine ? "fine" : "small";
  const src = useMemo(() => sealImage(seed, color, shape), [seed, color, shape]);
  return <img src={src} alt="" aria-hidden width={600} height={600} decoding="async" className={className} />;
}
