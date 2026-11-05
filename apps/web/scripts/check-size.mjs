// Fails the build if the app grows past what a cheap phone on a slow network can take.
// Run after the build, from apps/web: node scripts/check-size.mjs
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const KB = 1024;
const BUDGET = {
  firstJs: 170 * KB, // what must arrive before anything shows, gzipped
  css: 15 * KB,
  phoneImage: 130 * KB, // what a phone actually downloads
  anyImage: 290 * KB,
  allImages: 1100 * KB,
};
const dist = "dist";
const walk = (d) =>
  readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = walk(dist);
const gz = (f) => gzipSync(readFileSync(f)).length;
const html = readFileSync(join(dist, "index.html"), "utf8");
const first = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => join(dist, m[1]));
const firstJs = first.reduce((a, f) => a + gz(f), 0);
const css = files.filter((f) => f.endsWith(".css")).reduce((a, f) => a + gz(f), 0);
const images = files.filter((f) => /\.(webp|png|jpe?g)$/.test(f) && !f.includes("icons"));
const biggest = Math.max(0, ...images.map((f) => statSync(f).size));
const phone = Math.max(0, ...images.filter((f) => /-(640|860).webp$/.test(f)).map((f) => statSync(f).size));
const allImages = images.reduce((a, f) => a + statSync(f).size, 0);

const rows = [
  ["JavaScript before anything shows", firstJs, BUDGET.firstJs],
  ["CSS", css, BUDGET.css],
  ["Largest picture on a phone", phone, BUDGET.phoneImage],
  ["Largest picture on a computer", biggest, BUDGET.anyImage],
  ["All pictures", allImages, BUDGET.allImages],
];
let over = 0;
for (const [what, size, max] of rows) {
  const good = size <= max;
  if (!good) over++;
  console.log(`${good ? "ok  " : "OVER"} ${what}: ${(size / KB).toFixed(0)} KB of ${(max / KB).toFixed(0)} KB`);
}
process.exit(over ? 1 : 0);
