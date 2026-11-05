// Fails the build if a new migration could break the running version during a deploy.
// The old code keeps running while the new migration lands, so change in two steps: add first, remove in a later release.
// Migrations up to 009 were written before anything was live, so they are exempt.
// Run from apps/api: node scripts/check-migrations.mjs
import { readdirSync, readFileSync } from "node:fs";

const RULES = [
  [/\bdrop\s+column\b/i, "drops a column the running version may still read"],
  [/\bdrop\s+table\b/i, "drops a table the running version may still read"],
  [/\brename\s+(column|to)\b/i, "renames something the running version still uses"],
  [/\balter\s+column\s+\w+\s+type\b/i, "changes a column's type, which rewrites and locks the table"],
  [
    /\badd\s+column\s+\w+\s+[^,;]*\bnot\s+null\b(?![^,;]*\bdefault\b)/i,
    "adds a required column with no default, so old inserts fail",
  ],
  [
    /\bcreate\s+(unique\s+)?index\s+(?!concurrently)/i,
    "builds an index without CONCURRENTLY, which blocks writes (start the file with -- no-transaction)",
  ],
];
const FIRST_CHECKED = 10;
let bad = 0;
const files = readdirSync("migrations")
  .filter((f) => f.endsWith(".sql"))
  .sort();
for (const file of files) {
  if (Number.parseInt(file, 10) < FIRST_CHECKED) continue;
  const sql = readFileSync(`migrations/${file}`, "utf8").replace(/--.*$/gm, "");
  for (const [rule, why] of RULES) {
    if (rule.test(sql)) {
      console.error(`${file} ${why}`);
      bad++;
    }
  }
}
if (bad) process.exit(1);
console.log(`Migration check passed: ${files.length} files, safe from ${String(FIRST_CHECKED).padStart(3, "0")} on.`);
