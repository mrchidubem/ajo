// Breaks one protection at a time, runs the tests, and expects them to fail. A surviving break is a hole in the tests.
// Run from apps/api: node scripts/prove-tests-bite.mjs [words in the break's name, to run only those]
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const BREAKS = [
  [
    "webhook signature not checked",
    "src/modules/webhooks/service.ts",
    'if (!signature || !sameText(signature, expected)) throw new AppError("BAD_SIGNATURE");',
    "",
  ],
  [
    "webhook believed without asking Paystack",
    "src/modules/contributions/service.ts",
    'if (charge.status !== "success") {',
    "if (false) {",
  ],
  ["wrong amount accepted", "src/modules/contributions/service.ts", "charge.amountMinor !== row.amount_minor ||", ""],
  [
    "payout claim ignores the status",
    "src/modules/payouts/repository.ts",
    "where y.id=$1 and y.status='open' and ${EVERYONE_PAID} returning y.id",
    "where y.id=$1 and ${EVERYONE_PAID} returning y.id",
  ],
  [
    "stuck payout retried without asking",
    "src/modules/payouts/service.ts",
    "const known = await this.provider.lookup(id);",
    "const known = null as { status: string; transferCode: string } | null;",
  ],
  [
    "membership not checked on a circle",
    "src/modules/circles/repository.ts",
    "join memberships m on m.circle_id=c.id and m.user_id=$2 join users o",
    "left join memberships m on m.circle_id=c.id and m.user_id=$2 join users o",
  ],
  [
    "settling takes no row lock",
    "src/modules/contributions/repository.ts",
    'select * from contributions where reference=$1 ${lock ? "for update" : ""}',
    "select * from contributions where reference=$1",
  ],
  [
    "last place race takes no lock",
    "src/modules/circles/repository.ts",
    "select * from circles where id=$1 for update",
    "select * from circles where id=$1",
  ],
  [
    "duplicate charge counted",
    "src/modules/contributions/service.ts",
    "if (await this.repo.otherPaid(q, row.cycle_id, row.user_id, row.id)) {",
    "if (false) {",
  ],
  [
    "refund of a counted payment allowed",
    "src/modules/admin/service.ts",
    'if (await this.ledgerRepo.hasTransaction(this.db, `contribution:${contributionId}`)) throw new AppError("NOT_REFUNDABLE");',
    "",
  ],
  [
    "admin console open to all",
    "src/modules/auth/guards.ts",
    'if (!auth.isAdmin(c.get("user").email)) throw new AppError("NOT_FOUND");',
    "",
  ],
  ["CSRF not checked", "src/modules/auth/guards.ts", 'throw new AppError("CSRF");', ""],
  [
    "idle timeout not enforced",
    "src/modules/auth/repository.ts",
    "and last_seen_at>now()-make_interval(mins=>$2)\n         returning user_id",
    "and $2::int>0\n         returning user_id",
  ],
  [
    "reset token reusable",
    "src/modules/auth/repository.ts",
    "where token_hash=$1 and used_at is null and expires_at>now()",
    "where token_hash=$1 and expires_at>now()",
  ],
];

const only = process.argv.slice(2).join(" ");
let survived = 0;
for (const [name, file, from, to] of BREAKS.filter(([n]) => n.includes(only))) {
  const original = readFileSync(file, "utf8");
  if (!original.includes(from)) {
    console.log(`?? ${name}: the text to break wasn't found`);
    survived++;
    continue;
  }
  writeFileSync(file, original.replace(from, to));
  try {
    const r = spawnSync("npx vitest run --reporter=dot", { shell: true, encoding: "utf8", timeout: 240_000 });
    // colours off, so the summary line can be read
    const out = (r.stdout + r.stderr)
      .split(String.fromCharCode(27))
      .join("")
      .replace(/\[[0-9;]*m/g, "");
    const failed = /Tests\s+(\d+) failed/.exec(out)?.[1] ?? "0";
    if (failed === "0") survived++;
    console.log(`${failed === "0" ? "SURVIVED" : "caught  "} ${name} (${failed} tests failed)`);
  } finally {
    writeFileSync(file, original);
  }
}
console.log(survived ? `${survived} break(s) were not caught` : "Every break was caught.");
process.exit(survived ? 1 : 0);
