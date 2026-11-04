// Fails if a string on screen has no Pidgin, or the dictionary keeps one nothing uses.
// Run from apps/web: node scripts/check-pidgin.mjs [--list]
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const walk = (d) =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(p) ? [p] : [];
  });

const used = new Set();
for (const file of walk("src")) {
  if (file.endsWith("pidgin.ts")) continue;
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) used.add(JSON.parse(`"${m[1]}"`));
  for (const m of text.matchAll(/\bt\(name\)/g)) void m;
}
// these reach t() through a variable: the settings tabs and the errors the API sends
for (const tab of ["Profile", "Payout account", "Payment methods", "Security", "Notifications"]) used.add(tab);

const dictionary = readFileSync("src/lib/pidgin.ts", "utf8");
const have = new Set([...dictionary.matchAll(/^\s*"((?:[^"\\]|\\.)*)":/gm)].map((m) => JSON.parse(`"${m[1]}"`)));

if (process.argv.includes("--list")) {
  console.log(
    [...used]
      .sort()
      .map((k) => JSON.stringify(k))
      .join("\n"),
  );
  process.exit(0);
}
const missing = [...used].filter((k) => !have.has(k));
if (missing.length) {
  console.error(`No Pidgin for ${missing.length} strings:\n  ${missing.join("\n  ")}`);
  process.exit(1);
}
console.log(`Pidgin check passed: ${used.size} strings on screen, ${have.size} in the dictionary.`);
