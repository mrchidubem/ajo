// Runs Lighthouse on the built website, as a phone on a slow network, and fails below the floors.
// Run after the build, from apps/web: node scripts/check-lighthouse.mjs
// Serves dist with compression, because the real host compresses too.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const FLOORS = { performance: 90, accessibility: 100, "best-practices": 95, seo: 95 };
const PORT = 5188;
const out = mkdtempSync(join(tmpdir(), "ajo-lh-"));
const server = spawn("npx", ["-y", "serve@14", "-s", "-l", String(PORT), "dist"], { shell: true, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 8000));
const file = join(out, "report.json");
const run = spawnSync(
  "npx",
  [
    "-y",
    "lighthouse@12",
    `http://localhost:${PORT}/`,
    "--quiet",
    '--chrome-flags="--headless=new --no-sandbox"',
    "--only-categories=performance,accessibility,best-practices,seo",
    "--output=json",
    `--output-path="${file}"`,
    "--form-factor=mobile",
  ],
  { shell: true, encoding: "utf8", timeout: 240_000 },
);
if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"]);
else server.kill();
if (run.status !== 0) console.error(run.stderr?.slice(-400));
const report = JSON.parse(readFileSync(file, "utf8"));
rmSync(out, { recursive: true, force: true });
let low = 0;
for (const [key, floor] of Object.entries(FLOORS)) {
  const score = Math.round(report.categories[key].score * 100);
  if (score < floor) low++;
  console.log(`${score < floor ? "LOW " : "ok  "} ${key}: ${score} (floor ${floor})`);
}
for (const k of [
  "first-contentful-paint",
  "largest-contentful-paint",
  "total-blocking-time",
  "cumulative-layout-shift",
  "total-byte-weight",
]) {
  console.log(`     ${k}: ${report.audits[k].displayValue}`);
}
process.exit(low ? 1 : 0);
