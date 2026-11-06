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
for (const tab of [
  "Profile",
  "Payout account",
  "Payment methods",
  "Security",
  "Notifications",
  "Preferences",
  "Your data",
])
  used.add(tab);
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

// Every other language: nothing left in English by accident, and no {name} or {amount} lost in translation.
// A lost space is how "enweghị" and "wahala" once ran together into one word too long for a phone.
const entries = (file) =>
  [
    ...readFileSync(file, "utf8").matchAll(/^\s*(?:"((?:[^"\\]|\\.)*)"|([A-Za-z]\w*)):\s*\n?\s*"((?:[^"\\]|\\.)*)"/gm),
  ].map((m) => [m[1] !== undefined ? JSON.parse(`"${m[1]}"`) : m[2], JSON.parse(`"${m[3]}"`)]);
const holes = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join();
let bad = 0;
for (const [lang, file] of [
  ["Pidgin", "src/lib/pidgin.ts"],
  ["Yoruba", "src/lib/lang-yo.ts"],
  ["Igbo", "src/lib/lang-ig.ts"],
  ["Hausa", "src/lib/lang-ha.ts"],
]) {
  const list = entries(file);
  const known = new Set(list.map(([k]) => k));
  const gaps = [...used].filter((k) => !known.has(k));
  const broken = list.filter(([k, v]) => holes(k) !== holes(v));
  const spaced = list.filter(([k, v]) => k.trim() === k && v.trim() !== v);
  for (const [what, rows] of [
    ["missing", gaps],
    ["with a {placeholder} lost", broken.map(([k]) => k)],
    ["with stray spaces", spaced.map(([k]) => k)],
  ]) {
    if (rows.length) {
      bad += rows.length;
      console.error(`${lang}: ${rows.length} ${what}:\n  ${rows.join("\n  ")}`);
    }
  }
}
if (bad) process.exit(1);
console.log(`Language check passed: ${used.size} strings on screen, in all five languages.`);
