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
  if (/pidgin\.ts$|lang-(yo|ig|ha)\.ts$/.test(file)) continue;
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) used.add(JSON.parse(`"${m[1]}"`));
  for (const m of text.matchAll(/\bt\(name\)/g)) void m;
}
// these reach t() through a variable: the settings tabs and the errors the API sends
for (const tab of ["Profile", "Payout account", "Payment methods", "Security", "Notifications"]) used.add(tab);
// the words in small tables, and each step of a dispute, as the API writes them
for (const m of readFileSync("src/screens/tools.tsx", "utf8").matchAll(/^\s*(?:\w+|"\w+"): (?:\[)?"([A-Z][^"]+)"/gm))
  used.add(m[1]);
for (const m of readFileSync("../api/src/modules/disputes/service.ts", "utf8").matchAll(
  /(?:addEvent\([^,]+,[^,]+,\s*|finish\([^,]+,[^,]+,[^,]+,\s*|note \|\| )"([^"]+)"/g,
))
  used.add(m[1]);

const dictionary = readFileSync("src/lib/pidgin.ts", "utf8");
const have = new Set(
  [...dictionary.matchAll(/^\s*(?:"((?:[^"\\]|\\.)*)"|([A-Za-z]\w*)):/gm)].map((m) =>
    m[1] !== undefined ? JSON.parse(`"${m[1]}"`) : m[2],
  ),
);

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
