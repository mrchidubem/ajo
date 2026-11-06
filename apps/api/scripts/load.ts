// Many circles paying at the same moment, over real HTTP, against a real PostgreSQL. Then it checks every kobo.
// TEST TOOL ONLY. Paystack and Redis are the same stand-ins the tests use.
// Run from apps/api: npx tsx scripts/load.ts [circles] [members] [at once]
import { NoGoogle, NoPush } from "../src/kernel/adapters.js";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import EmbeddedPostgres from "embedded-postgres";
import { paymentFeeMinor } from "@ajo/shared";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { buildContainer } from "../src/container.js";
import { jobHandlers } from "../src/job-handlers.js";
import { createPool, migrate } from "../src/kernel/db.js";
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

const CIRCLES = Number(process.argv[2] ?? 100);
const MEMBERS = Number(process.argv[3] ?? 10);
const AT_ONCE = Number(process.argv[4] ?? 50);
const ROUND = 1_000_000;
const SECRET = "sk_test_load";

const dir = mkdtempSync(join(tmpdir(), "ajo-load-"));
const port = 55000 + Math.floor(Math.random() * 500);
const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user: "ajo",
  password: "ajo",
  port,
  persistent: false,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => {},
  onError: () => {},
});
await pg.initialise();
await pg.start();
await pg.createDatabase("ajo");
const url = `postgres://ajo:ajo@localhost:${port}/ajo`;
const db = createPool(url);
await migrate(db, fileURLToPath(new URL("../migrations", import.meta.url)));

const cfg = loadConfig({
  NODE_ENV: "test",
  DATABASE_URL: url,
  CSRF_SECRET: "x".repeat(40),
  DATA_KEY: "y".repeat(40),
  PAYSTACK_SECRET_KEY: SECRET,
  IDENTITY_REQUIRED: "off",
  APP_URL: "http://localhost:5173",
});
const queue = new MemQueue();
const paystack = new FakePaystack();
const k = buildContainer(cfg, {
  db,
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
  report: (e) => console.error(e),
});
// the general per-minute cap is per address, and this is one address pretending to be thousands of phones
k.rate.check = (async () => {}) as typeof k.rate.check;
const app = createApp(k);
const httpPort = port + 1;
const server = serve({ fetch: app.fetch, port: httpPort });
const handlers = jobHandlers(k);
const BASE = `http://localhost:${httpPort}/api/v1`;

/** Straight into the tables: signing thousands of people up isn't what is being measured. */
console.log(`Setting up ${CIRCLES} circles of ${MEMBERS}...`);
type Who = { id: string; cookie: string; csrf: string };
const people: Who[][] = [];
const cycles: string[] = [];
for (let c = 0; c < CIRCLES; c++) {
  const group: Who[] = [];
  for (let m = 0; m < MEMBERS; m++) {
    const token = randomBytes(32).toString("base64url");
    const u = await db.query("insert into users(email,name,password_hash) values ($1,$2,'!') returning id", [
      `m${c}-${m}@load.test`,
      `Member ${m + 1}`,
    ]);
    const id = u.rows[0].id as string;
    await db.query("insert into sessions(token_hash,user_id,expires_at) values ($1,$2,now()+interval '1 day')", [
      createHash("sha256").update(token).digest(),
      id,
    ]);
    group.push({ id, cookie: `__Host-session=${token}`, csrf: "" });
  }
  const circle = await db.query(
    `insert into circles(owner_id,name,contribution_minor,frequency,max_members,starts_on,status,holdback_pct)
     values ($1,$2,$3,'monthly',$4,current_date,'running',20) returning id`,
    [group[0]!.id, `Load ${c}`, ROUND, MEMBERS],
  );
  const circleId = circle.rows[0].id as string;
  for (const [i, g] of group.entries()) {
    await db.query("insert into memberships(circle_id,user_id,payout_position) values ($1,$2,$3)", [
      circleId,
      g.id,
      i + 1,
    ]);
    const y = await db.query(
      "insert into cycles(circle_id,number,due_on,recipient_id) values ($1,$2,current_date+($2-1)*30,$3) returning id",
      [circleId, i + 1, g.id],
    );
    if (i === 0) cycles.push(y.rows[0].id as string);
  }
  people.push(group);
}

const times: number[] = [];
let failures = 0;
async function timed(run: () => Promise<Response>) {
  const started = performance.now();
  const r = await run();
  times.push(performance.now() - started);
  if (!r.ok) failures++;
  return r;
}

/** One member, all the way: who am I, start the payment, Paystack's signed webhook arrives. */
async function onePayment(who: Who, cycleId: string) {
  const headers = { cookie: who.cookie, origin: cfg.APP_URL };
  const me = await timed(() => fetch(`${BASE}/users/me`, { headers }));
  const csrf = ((await me.json()) as { csrfToken: string }).csrfToken;
  const start = await timed(() =>
    fetch(`${BASE}/cycles/${cycleId}/contributions`, {
      method: "POST",
      headers: {
        ...headers,
        "content-type": "application/json",
        "x-csrf-token": csrf,
        "idempotency-key": randomUUID(),
      },
      body: "{}",
    }),
  );
  const { reference } = (await start.json()) as { reference: string };
  const charge = paystack.charges.get(reference)!;
  charge.status = "success";
  const raw = JSON.stringify({
    event: "charge.success",
    data: { id: reference, reference, amount: charge.amountMinor, currency: "NGN" },
  });
  await timed(() =>
    fetch(`${BASE}/webhooks/paystack`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-paystack-signature": createHmac("sha512", SECRET).update(raw).digest("hex"),
      },
      body: raw,
    }),
  );
}

const work: [Who, string][] = people.flatMap((group, c) => group.map((who) => [who, cycles[c]!] as [Who, string]));
console.log(`Paying ${work.length} contributions, ${AT_ONCE} at a time...`);
const started = performance.now();
let next = 0;
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    while (next < work.length) {
      const [who, cycleId] = work[next++]!;
      await onePayment(who, cycleId).catch((e) => {
        failures++;
        console.error(String(e).slice(0, 200));
      });
    }
  }),
);
const httpSeconds = (performance.now() - started) / 1000;

// the workers catch up, also at the same time
const drainStarted = performance.now();
for (;;) {
  await k.notifications.publishOutbox();
  const batch = queue.jobs.splice(0, AT_ONCE);
  if (!batch.length) break;
  await Promise.all(batch.map((j) => handlers[j.queue](j.payload.id)));
}
const drainSeconds = (performance.now() - drainStarted) / 1000;

const sorted = [...times].sort((a, b) => a - b);
const pct = (p: number) => Math.round(sorted[Math.floor((sorted.length - 1) * p)] ?? 0);
const one = async (sql: string) => (await db.query(sql)).rows[0];
const paid = await one("select count(*)::int as n from contributions where status='paid'");
const pots = await one(
  "select count(*)::int as n,coalesce(sum(net_minor+holdback_minor),0)::bigint as total from cycles where status='paid_out'",
);
const transfers = paystack.transferCalls.length;
const uniqueTransfers = new Set(paystack.transferCalls.map((t) => t.reference)).size;
const problems = (await k.ledger.reconcile()).filter((p) => p.problem !== "paid_not_at_provider");

const expected = {
  paid: CIRCLES * MEMBERS,
  pots: CIRCLES,
  total: CIRCLES * MEMBERS * ROUND,
};
const checks: [string, boolean][] = [
  ["no request failed", failures === 0],
  ["every payment counted, once", paid.n === expected.paid],
  ["every pot went out, once", pots.n === expected.pots && transfers === uniqueTransfers],
  ["the pots hold exactly what was paid in", pots.total === expected.total],
  ["the books and the seals check out", problems.length === 0],
];
console.log(`
${work.length} payments, ${times.length} requests in ${httpSeconds.toFixed(1)}s (${Math.round(times.length / httpSeconds)} a second), workers ${drainSeconds.toFixed(1)}s
Each request: p50 ${pct(0.5)}ms, p95 ${pct(0.95)}ms, p99 ${pct(0.99)}ms, slowest ${pct(1)}ms
Fee charged per payment: ${paymentFeeMinor(ROUND)} kobo`);
for (const [what, good] of checks) console.log(`${good ? "ok  " : "FAIL"} ${what}`);
if (problems.length) console.log(problems.slice(0, 10));

server.close();
await db.end();
await pg.stop();
rmSync(dir, { recursive: true, force: true });
process.exit(checks.every(([, good]) => good) ? 0 : 1);
