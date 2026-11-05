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
  [
    "wrong amount accepted",
    "src/modules/contributions/service.ts",
    "charge.amountMinor !== row.amount_minor + row.fee_minor ||",
    "",
  ],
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
    'if (await this.ledgerRepo.hasTransaction(this.db, `contribution:${contributionId}`))\n      throw new AppError("NOT_REFUNDABLE");',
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

// the protections added for missed payments, turns, trust and accounts. Each runs against its own test file.
const NEWER = "test/api/protection.test.ts";
const NEW_BREAKS = [
  [
    "no holdback from an early pot",
    "src/modules/protection/service.ts",
    "const hold = holdbackMinor(c.pot_minor, rules.holdback_pct, later * rules.contribution_minor);",
    "const hold = 0;",
  ],
  ["grace days ignored", "src/modules/protection/repository.ts", "y.due_on+c.grace_days<$1::date", "y.due_on<$1::date"],
  [
    "an open dispute doesn't protect",
    "src/modules/protection/repository.ts",
    "and not exists (select 1 from disputes d where d.cycle_id=y.id and d.user_id=u.id and d.status='open')",
    "",
  ],
  ["a retry pays a new amount", "src/modules/payouts/service.ts", "if (net === null) {", "if (true) {"],
  [
    "a debt isn't taken from the pot",
    "src/modules/protection/service.ts",
    "for (const debt of await this.repo.openDebts(q, c.circle_id, c.recipient_id)) {",
    "for (const debt of [] as MissRow[]) {",
  ],
  [
    "a debtor can join another circle",
    "src/modules/circles/service.ts",
    'const circleId = this.circleIdFromInvite(token);\n    if (await this.protection.hasOpenDebt(u.id)) throw new AppError("OPEN_DEBT");',
    "const circleId = this.circleIdFromInvite(token);",
  ],
  [
    "held money never comes home",
    "src/modules/protection/service.ts",
    "let free = available - Math.min(available, stillToPay);",
    "let free = 0;",
  ],
  [
    "a broken seal goes unnoticed",
    "src/modules/ledger/service.ts",
    "if (s.seq !== expected || s.prev_hash !== prev || s.hash !== hash) {",
    "if (false) {",
  ],
  ["a forged receipt passes", "src/modules/trust/service.ts", "|| !sameText(signature, this.sign(kind, id))", ""],
  ["a receipt shows the full name", "src/modules/trust/service.ts", "name: maskedName(c.payer),", "name: c.payer,"],
  [
    "anyone can revoke a record link",
    "src/modules/trust/repository.ts",
    "update record_shares set revoked_at=now() where id=$1 and user_id=$2",
    "update record_shares set revoked_at=now() where id=$1 and $2::uuid is not null",
  ],
  [
    "a swap agreed by the asker",
    "src/modules/turns/service.ts",
    'if (yes) throw new AppError("NOT_YOUR_TURN_TO_CONFIRM");',
    "",
  ],
  [
    "a claimed turn can be swapped",
    "src/modules/turns/service.ts",
    'if (x.status !== "open" || y.status !== "open" || x.payout_attempt > 0 || y.payout_attempt > 0)',
    "if (false)",
  ],
  [
    "the asker votes for themselves",
    "src/modules/turns/service.ts",
    'return v.kind === "emergency_turn" ? v.asked_by !== userId : ownerId !== userId;',
    "return true;",
  ],
  [
    "a screenshot makes a payment count",
    "src/modules/disputes/service.ts",
    "if (!reference || !(await this.repo.ownReference(this.db, reference, cycleId, userId)))",
    "if (!reference)",
  ],
  [
    "an admin invents a payment",
    "src/modules/disputes/service.ts",
    'if (outcome !== "paid" && outcome !== "already_paid")\n        throw',
    "if (false)\n        throw",
  ],
  [
    "cash confirmed by whoever recorded it",
    "src/modules/cash/service.ts",
    "if (userId === r.recorded_by) return false;",
    "",
  ],
  [
    "the worker sends a cash pot",
    "src/modules/payouts/service.ts",
    'if (cycle.money_mode === "cash") return "cash" as const;',
    "",
  ],
  [
    "no identity check before a pot",
    "src/modules/payouts/service.ts",
    'if (this.cfg.IDENTITY_REQUIRED === "on" && cycle.recipient_identity !== "verified") {',
    "if (false) {",
  ],
  [
    "email changed with one code",
    "src/modules/account/service.ts",
    'sameText(t.oldCode, this.code("email-old", ticketId, oldCode)) &&',
    "",
  ],
  [
    "someone else's email ticket works",
    "src/modules/account/service.ts",
    'if (t.userId !== u.id) throw new AppError("BAD_CODE");\n    const good',
    "const good",
  ],
  ["any file is taken as a picture", "src/kernel/images.ts", 'if (!type) throw new AppError("BAD_IMAGE");', ""],
  [
    "a stranger can see a photo",
    "src/modules/account/repository.ts",
    "u.photo is not null and (u.id=$1 or exists (",
    "u.photo is not null and (u.id=$1 or true or exists (",
  ],
  [
    "members read each other's messages",
    "src/modules/account/repository.ts",
    "where m.circle_id=$1 and (m.from_id=$2 or m.to_id=$2) order by",
    "where m.circle_id=$1 and $2::uuid is not null order by",
  ],
  [
    "a card replaced without Paystack's yes",
    "src/modules/account/service.ts",
    'if (v.status !== "success") {',
    "if (false) {",
  ],
  [
    "deleted while others depend on you",
    "src/modules/account/service.ts",
    'if (await this.repo.blocksDeletion(q, u.id)) throw new AppError("CANT_DELETE");',
    "",
  ],
  [
    "the fee goes unbooked",
    "src/modules/contributions/service.ts",
    '{ kind: "ajo_fees", amountMinor: -row.fee_minor },',
    "",
  ],
];

const only = process.argv.slice(2).join(" ");
let survived = 0;
let unknown = 0;
const ALL = [...BREAKS.map((b) => [...b, ""]), ...NEW_BREAKS.map((b) => [...b, NEWER])];
for (const [name, file, from, to, tests] of ALL.filter(([n]) => n.includes(only))) {
  const original = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  if (!original.includes(from)) {
    console.log(`?? ${name}: the text to break wasn't found`);
    survived++;
    continue;
  }
  writeFileSync(
    file,
    original.replace(from, () => to),
  );
  try {
    const r = spawnSync(`npx vitest run --reporter=dot ${tests}`, { shell: true, encoding: "utf8", timeout: 900_000 });
    // colours off, so the summary line can be read
    const out = (r.stdout + r.stderr)
      .split(String.fromCharCode(27))
      .join("")
      .replace(/\[[0-9;]*m/g, "");
    const failed = /Tests\s+(\d+) failed/.exec(out)?.[1];
    const finished = /Tests\s+\d+ (failed|passed)/.test(out);
    // no summary means the run never finished, which proves nothing either way
    if (!finished) unknown++;
    else if (!failed) survived++;
    console.log(`${!finished ? "NO RESULT" : failed ? "caught  " : "SURVIVED"} ${name} (${failed ?? 0} tests failed)`);
  } finally {
    writeFileSync(file, original);
  }
}
console.log(survived || unknown ? `${survived} not caught, ${unknown} with no result` : "Every break was caught.");
process.exit(survived || unknown ? 1 : 0);
