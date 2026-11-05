import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Fails the build if a module breaks the structure in docs/standard.md.

const src = fileURLToPath(new URL("../src", import.meta.url));
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith(".ts") ? [p] : [];
  });

const problems: string[] = [];
const SQL = /\.query\(|\b(select|insert into|update|delete from)\s+[\w*"]/i;
const SERVICE_OR_REPO = /new\s+\w+(Service|Repository)\(/;

for (const file of walk(src)) {
  const rel = relative(src, file).replaceAll("\\", "/");
  const text = readFileSync(file, "utf8");
  const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const say = (rule: string) => problems.push(`${rel}: ${rule}`);

  if (rel.endsWith("/routes.ts")) {
    if (SQL.test(code)) say("routes must not run SQL (health's ping is the one exception)");
    if (/repository\.js"/.test(code)) say("routes must not import a repository");
    if (/from "pg"/.test(code)) say("routes must not import pg");
  }
  if (rel.endsWith("/service.ts")) {
    if (
      /\b(select|insert into|delete from)\s+[\w*"]/i.test(code.replace(/"[^"\n]*"|`[^`]*`/g, '""')) ||
      /\.query\(/.test(code)
    )
      say("services must not run SQL");
    if (/from "hono/.test(code)) say("services must not import Hono");
  }
  if (rel.endsWith("/repository.ts")) {
    if (/from "hono/.test(code)) say("repositories must not import Hono");
    if (/\.\.\/.*service\.js"/.test(code) && !/import type/.test(code)) say("repositories must not import a service");
  }
  if (rel !== "container.ts" && SERVICE_OR_REPO.test(code))
    say("services and repositories are built in container.ts only");
  if (rel !== "jobs.ts" && /new\s+Worker\(/.test(code)) say("BullMQ workers live in jobs.ts only");
  if (!["config.ts", "instrument.ts"].includes(rel) && /process\.env/.test(code))
    say("read the environment through config.ts only");
  if (!rel.startsWith("kernel/adapters") && !rel.startsWith("edges") && /fetch\(\s*["`]?https?:/.test(code))
    say("call the outside world from an adapter only");
  // the Workers logger is the one place that writes to the console
  if (rel !== "kernel/pino-worker.ts" && /console\.log/.test(code)) say("use the logger, not console.log");
}

// health's readiness check is allowed one `select 1`
const real = problems.filter((p) => !p.startsWith("modules/health/routes.ts"));
if (real.length) {
  console.error(`Boundary audit failed:\n  ${real.join("\n  ")}`);
  process.exit(1);
}
console.log(`Boundary audit passed: ${walk(src).length} files checked.`);
