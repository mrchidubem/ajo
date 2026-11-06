// A backup nobody has restored isn't a backup. This makes real data, copies the database while stopped, brings the copy up
// somewhere else, and proves the money and the seals survived, and that a tampered copy gets caught.
// TEST TOOL ONLY. On this laptop the copy is of the files, because embedded Postgres ships no pg_dump.
// On the real database the same checks run after a Neon point-in-time restore: see docs/runbook.md.
// Run from apps/api: npx tsx scripts/restore-drill.ts
import { NoGoogle, NoPush } from "../src/kernel/adapters.js";
import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import { loadConfig } from "../src/config.js";
import { buildContainer } from "../src/container.js";
import { jobHandlers } from "../src/job-handlers.js";
import { createPool, type Db, migrate } from "../src/kernel/db.js";
import { createLogger } from "../src/kernel/logger.js";
import {
  FakeBreached,
  FakeIdentity,
  FakePaystack,
  MemEmail,
  MemKeyValue,
  MemQueue,
  MemTexts,
} from "../test/harness/fakes.js";

const base = mkdtempSync(join(tmpdir(), "ajo-drill-"));
const firstDir = join(base, "first");
const copyDir = join(base, "copy");
const firstPort = 55600 + Math.floor(Math.random() * 100);
const copyPort = firstPort + 200;
const postgres = (dir: string, port: number) =>
  new EmbeddedPostgres({
    databaseDir: dir,
    user: "ajo",
    password: "ajo",
    port,
    persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {},
    onError: () => {},
  });

const first = postgres(firstDir, firstPort);
await first.initialise();
await first.start();
await first.createDatabase("ajo");
const firstUrl = `postgres://ajo:ajo@localhost:${firstPort}/ajo`;
const db = createPool(firstUrl);
await migrate(db, fileURLToPath(new URL("../migrations", import.meta.url)));

const container = (pool: Db, paystack: FakePaystack, queue: MemQueue) =>
  buildContainer(
    loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: "unused",
      CSRF_SECRET: "x".repeat(40),
      DATA_KEY: "y".repeat(40),
      PAYSTACK_SECRET_KEY: "sk_test_drill",
      IDENTITY_REQUIRED: "off",
    }),
    {
      db: pool,
      kv: new MemKeyValue(),
      queue,
      email: new MemEmail(),
      payments: paystack,
      payouts: paystack,
      breached: new FakeBreached(),
      texts: new MemTexts(),
      identity: new FakeIdentity(),
      push: new NoPush(),
      google: new NoGoogle(),
      log: createLogger("silent"),
      report: () => {},
    },
  );
const paystack = new FakePaystack();
const queue = new MemQueue();
const k = container(db, paystack, queue);
const handlers = jobHandlers(k);

console.log("Making real data: a circle, a missed payment, a held-back pot...");
const ids: string[] = [];
for (const n of [1, 2, 3, 4]) {
  const r = await db.query("insert into users(email,name,password_hash) values ($1,$2,'!') returning id", [
    `d${n}@drill.test`,
    `Drill ${n}`,
  ]);
  ids.push(r.rows[0].id);
}
const circle = await db.query(
  `insert into circles(owner_id,name,contribution_minor,frequency,max_members,starts_on,status,holdback_pct)
   values ($1,'Drill circle',1000000,'monthly',4,current_date,'running',20) returning id`,
  [ids[0]],
);
const circleId = circle.rows[0].id as string;
const cycleIds: string[] = [];
for (const [i, id] of ids.entries()) {
  await db.query("insert into memberships(circle_id,user_id,payout_position) values ($1,$2,$3)", [circleId, id, i + 1]);
  const y = await db.query(
    "insert into cycles(circle_id,number,due_on,recipient_id) values ($1,$2,current_date+($2-1)*30,$3) returning id",
    [circleId, i + 1, id],
  );
  cycleIds.push(y.rows[0].id);
}
const session = async (userId: string) => ({
  id: userId,
  email: (await db.query("select email from users where id=$1", [userId])).rows[0].email,
});
const drain = async () => {
  for (;;) {
    await k.notifications.publishOutbox();
    const job = queue.jobs.shift();
    if (!job) return;
    await handlers[job.queue](job.payload.id);
  }
};
const pay = async (userId: string, cycleId: string) => {
  const s = await session(userId);
  const { reference } = await k.contributions.start(s as never, cycleId, randomUUID(), false);
  paystack.charges.get(reference)!.status = "success";
  await k.contributions.confirmCharge(reference);
  await drain();
};
for (const id of ids) await pay(id, cycleIds[0]!); // round 1: everyone pays, part of the pot is held back
for (const id of ids.slice(1)) await pay(id, cycleIds[1]!); // round 2: the first receiver stops paying
const later = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
await k.protection.closeOverdue(later);
await drain();

const fingerprint = async (pool: Db) => {
  const q = async (sql: string) => (await pool.query(sql)).rows[0];
  return {
    entries: (await q(
      "select count(*)::int as n,coalesce(sum(abs(amount_minor)),0)::bigint as total from ledger_entries",
    )) as object,
    paid: (await q(
      "select count(*)::int as n,sum(amount_minor)::bigint as total from contributions where status='paid'",
    )) as object,
    seals: (await q("select count(*)::int as n,max(seq)::int as tip from book_seals")) as object,
    tipHash: (await q("select hash from book_seals order by circle_id,seq desc limit 1")).hash as string,
    held: (await q(
      "select sum(held_minor)::bigint as h,sum(covered_minor)::bigint as c,sum(released_minor)::bigint as r from holdbacks",
    )) as object,
    missed: (await q("select count(*)::int as n,sum(owed_minor)::bigint as owed from missed_payments")) as object,
  };
};
const before = await fingerprint(db);
console.log("Before:", JSON.stringify(before));

await db.end();
await first.stop();
cpSync(firstDir, copyDir, { recursive: true });
rmSync(join(copyDir, "postmaster.pid"), { force: true });

const copy = postgres(copyDir, copyPort);
await copy.start();
const restored = createPool(`postgres://ajo:ajo@localhost:${copyPort}/ajo`);
const after = await fingerprint(restored);
console.log("After: ", JSON.stringify(after));

const k2 = container(restored, new FakePaystack(), new MemQueue());
const problems = (await k2.ledger.reconcile()).filter(
  (p) => p.problem !== "paid_not_at_provider" && p.problem !== "provider_list_unavailable",
);
const same = JSON.stringify(before) === JSON.stringify(after);

// and a restore can't quietly hand back a changed book: rewrite one line and it must be caught
await restored.query("alter table book_seals disable trigger book_seals_ro");
await restored.query(
  `update book_seals set canon=replace(canon,'"pool":1000000','"pool":2000000') where seq=2 and circle_id=$1`,
  [circleId],
);
await restored.query("alter table book_seals enable trigger book_seals_ro");
const caught = (await k2.ledger.brokenSeals()).length > 0;

const checks: [string, boolean][] = [
  ["every figure matches after the restore", same],
  ["the restored books check out, and every seal chain is whole", problems.length === 0],
  ["a line changed in the restored copy is caught", caught],
];
for (const [what, good] of checks) console.log(`${good ? "ok  " : "FAIL"} ${what}`);
if (problems.length) console.log(problems);

await restored.end();
await copy.stop();
rmSync(base, { recursive: true, force: true });
process.exit(checks.every(([, good]) => good) ? 0 : 1);
