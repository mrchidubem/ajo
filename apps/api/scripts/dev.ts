// The whole product on one laptop: a real PostgreSQL and the real API, with a Paystack you can click through.
// TEST TOOL ONLY, nothing in src imports it. Production runs dist/server.js and dist/jobs.js, with Redis.
// Stand-ins here: Redis (in memory, jobs run in-process), Paystack (the same HTTP contract, on :8788), email (kept in memory).
import { createHmac, randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { NodeLive } from "../src/kernel/live-node.js";
import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import EmbeddedPostgres from "embedded-postgres";
import { Hono } from "hono";
import { MemKeyValue } from "../test/harness/fakes.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { buildContainer, type Container } from "../src/container.js";
import { jobHandlers } from "../src/job-handlers.js";
import {
  GoogleOAuth,
  LogEmail,
  LogTexts,
  NoBreachCheck,
  NoPush,
  Paystack,
  SimulatedIdentity,
  SimulatedPayouts,
} from "../src/kernel/adapters.js";
import { createPool, migrate } from "../src/kernel/db.js";
import { createLogger } from "../src/kernel/logger.js";
import type { EmailMessage, JobPayload, JobQueue, QueueName } from "../src/kernel/ports.js";

const API_PORT = Number(process.env.PORT ?? 8787);
const PAYSTACK_PORT = Number(process.env.PAYSTACK_PORT ?? 8788);
const PG_PORT = Number(process.env.PG_PORT ?? 54329);
// PAYSTACK_REAL=1 talks to Paystack's real test mode (its pop-up and checkout) instead of the stand-in. Test keys only.
const REAL_PAYSTACK = process.env.PAYSTACK_REAL === "1";
if (REAL_PAYSTACK && !process.env.PAYSTACK_SECRET_KEY?.startsWith("sk_test_"))
  throw new Error("PAYSTACK_REAL needs a test key");
const SECRET = REAL_PAYSTACK ? process.env.PAYSTACK_SECRET_KEY! : "sk_test_local_stand_in";
const APP_URL = process.env.APP_URL ?? "http://localhost:5173";
const DATA_DIR = fileURLToPath(new URL(process.env.PG_DATA ?? "../.pgdata", import.meta.url));

const fresh = !existsSync(`${DATA_DIR}/PG_VERSION`);
if (fresh) mkdirSync(DATA_DIR, { recursive: true });
const pg = new EmbeddedPostgres({
  databaseDir: DATA_DIR,
  user: "ajo",
  password: "ajo",
  port: PG_PORT,
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => {},
  onError: () => {},
});
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase("ajo");
const url = `postgres://ajo:ajo@localhost:${PG_PORT}/ajo`;
const db = createPool(url);
await migrate(db, fileURLToPath(new URL("../migrations", import.meta.url)));

const cfg = loadConfig({
  NODE_ENV: "development",
  PORT: String(API_PORT),
  DATABASE_URL: url,
  CSRF_SECRET: "local-only-csrf-secret-local-only-csrf",
  DATA_KEY: "local-only-data-key-local-only-data-key",
  PAYSTACK_SECRET_KEY: SECRET,
  PAYSTACK_BASE_URL: REAL_PAYSTACK ? "https://api.paystack.co" : `http://localhost:${PAYSTACK_PORT}`,
  APP_URL,
  ADMIN_EMAILS: process.env.ADMIN_EMAILS ?? "admin@ajo.test",
  BREACH_CHECK: "off",
  IDENTITY_REQUIRED: process.env.IDENTITY_REQUIRED ?? "off",
});

const emails: EmailMessage[] = [];
const texts: { to: string; channel: string; text: string }[] = [];
const late: { k?: Container } = {};

/** Jobs run in this process, a moment later, so a request still answers before its job runs. */
class InlineQueue implements JobQueue {
  private readonly seen = new Set<string>();
  async enqueue(queue: QueueName, jobId: string, payload: JobPayload) {
    const key = `${queue}:${jobId}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    setTimeout(
      () =>
        void jobHandlers(late.k!)
          [queue](payload.id)
          .catch((e) => console.error("job failed", queue, e)),
      200,
    );
  }
  async ping() {}
}

// with WORKERS=1 this file only provides Postgres, the checkout and the mailbox, and `wrangler dev` is the API
const WORKERS = process.env.WORKERS === "1";
const paystack = new Paystack(SECRET, cfg.PAYSTACK_BASE_URL);
const live = new NodeLive();
const k = buildContainer(cfg, {
  db,
  kv: new MemKeyValue(),
  queue: new InlineQueue(),
  email: new LogEmail((m) => {
    emails.push(m);
    console.log(`\n✉  ${m.to}: ${m.subject}`);
  }),
  payments: paystack,
  payouts: new SimulatedPayouts(),
  breached: new NoBreachCheck(),
  texts: new LogTexts((m) => {
    texts.push(m);
    console.log(`\n✆  ${m.channel} ${m.to}: ${m.text}`);
  }),
  identity: new SimulatedIdentity(),
  push: new NoPush(),
  google: new GoogleOAuth(
    "local",
    "local",
    `http://localhost:${PAYSTACK_PORT}/google/auth`,
    `http://localhost:${PAYSTACK_PORT}/google/token`,
  ),
  log: createLogger(process.env.LOG_LEVEL ?? "warn"),
  report: (e) => console.error(e),
  live,
});
late.k = k;
if (!WORKERS) {
  setInterval(() => void k.notifications.publishOutbox().catch(() => {}), 1500);
  live.attach(serve({ fetch: createApp(k).fetch, port: API_PORT }) as Server, k.kv);
}

// ---- Paystack's HTTP contract, as far as Ajo uses it ----
type Tx = {
  reference: string;
  amount: number;
  email: string;
  callback: string;
  status: string;
  id: number;
  paidAt?: string;
};
const txs = new Map<string, Tx>();
// real Paystack ids never repeat; a restart here keeps the database, so these must not repeat either
let nextId = Date.now();
const REAL_FEE = 0.015;
const signedWebhook = async (event: string, data: object) => {
  const raw = JSON.stringify({ event, data });
  await fetch(`http://localhost:${API_PORT}/api/v1/webhooks/paystack`, {
    method: "POST",
    body: raw,
    headers: {
      "content-type": "application/json",
      "x-paystack-signature": createHmac("sha512", SECRET).update(raw).digest("hex"),
    },
  });
};
const ps = new Hono();
ps.use("*", async (c, next) => {
  const open =
    c.req.path.startsWith("/checkout") ||
    c.req.path.startsWith("/dev") ||
    c.req.path.startsWith("/google") ||
    c.req.path === "/emails";
  if (!open && c.req.header("authorization") !== `Bearer ${SECRET}`)
    return c.json({ status: false, message: "Invalid key" }, 401);
  await next();
});
ps.post("/transaction/initialize", async (c) => {
  const b = await c.req.json();
  txs.set(b.reference, {
    reference: b.reference,
    amount: b.amount,
    email: b.email,
    callback: b.callback_url,
    status: "abandoned",
    id: nextId++,
  });
  return c.json({
    status: true,
    data: {
      authorization_url: `http://localhost:${PAYSTACK_PORT}/checkout/${b.reference}`,
      reference: b.reference,
      access_code: randomUUID(),
    },
  });
});
ps.get("/transaction/verify/:ref", (c) => {
  const t = txs.get(c.req.param("ref"));
  if (!t) return c.json({ status: false, message: "Not found" }, 404);
  return c.json({
    status: true,
    data: {
      status: t.status,
      amount: t.amount,
      fees: Math.round(t.amount * REAL_FEE),
      currency: "NGN",
      reference: t.reference,
      authorization: {
        authorization_code: `AUTH_local_${t.email}`,
        reusable: true,
        brand: "visa",
        last4: "4081",
        exp_month: "12",
        exp_year: "2030",
      },
    },
  });
});
ps.post("/transaction/charge_authorization", async (c) => {
  const b = await c.req.json();
  txs.set(b.reference, {
    reference: b.reference,
    amount: b.amount,
    email: b.email,
    callback: "",
    status: "success",
    id: nextId++,
    paidAt: new Date().toISOString(),
  });
  return c.json({ status: true, data: { status: "success", reference: b.reference } });
});
ps.post("/refund", (c) => c.json({ status: true, data: {} }));
// the bank mandate, approved straight away here
const mandates = new Map<string, { callback: string; active: boolean }>();
ps.post("/customer/authorization/initialize", async (c) => {
  const b = await c.req.json();
  const reference = `mandate_${randomUUID().slice(0, 12)}`;
  mandates.set(reference, { callback: b.callback_url, active: false });
  return c.json({
    status: true,
    data: {
      reference,
      access_code: randomUUID(),
      redirect_url: `http://localhost:${PAYSTACK_PORT}/checkout/mandate/${reference}`,
    },
  });
});
ps.get("/customer/authorization/verify/:ref", (c) => {
  const m = mandates.get(c.req.param("ref"));
  return c.json({
    status: true,
    data: { active: m?.active === true, authorization_code: "AUTH_local_mandate", bank: "GTBank", last4: "6789" },
  });
});
ps.get("/checkout/mandate/:ref", (c) => {
  const m = mandates.get(c.req.param("ref"));
  if (!m) return c.text("Unknown mandate", 404);
  m.active = true;
  const back = new URL(m.callback);
  back.searchParams.set("method", c.req.param("ref"));
  return c.redirect(back.toString());
});
ps.get("/transaction", (c) =>
  c.json({
    status: true,
    data: [...txs.values()].filter((t) => t.status === "success").map((t) => ({ reference: t.reference })),
  }),
);
ps.get("/bank/resolve", (c) => c.json({ status: true, data: { account_name: "LOCAL TEST ACCOUNT" } }));
ps.post("/transferrecipient", (c) =>
  c.json({ status: true, data: { recipient_code: `RCP_${randomUUID().slice(0, 8)}` } }),
);

ps.get("/checkout/:ref", (c) => {
  const t = txs.get(c.req.param("ref"));
  if (!t) return c.text("Unknown payment", 404);
  return c.html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test checkout</title>
<body style="font:16px system-ui;background:#f4f4f1;display:grid;place-items:center;min-height:100vh;margin:0"><form method="post" style="background:#fff;padding:28px;max-width:360px;width:90%;border-top:4px solid #0d0d0d">
<p style="margin:0;color:#8a5300;font-size:13px">Local test checkout. Not Paystack, and no money moves.</p><h1 style="font-size:36px;margin:10px 0 4px">NGN ${(t.amount / 100).toLocaleString()}</h1><p style="margin:0 0 20px;color:#555">${t.email.replace(/[<>&"]/g, "")}</p>
<button name="outcome" value="success" style="width:100%;min-height:48px;border:0;background:#c9320f;color:#fff;font:600 16px system-ui;cursor:pointer">Pay with test card</button>
<button name="outcome" value="failed" style="width:100%;min-height:48px;border:2px solid #0d0d0d;background:#fff;margin-top:8px;font:600 16px system-ui;cursor:pointer">Decline this card</button></form>`);
});
ps.post("/checkout/:ref", async (c) => {
  const t = txs.get(c.req.param("ref"));
  if (!t) return c.text("Unknown payment", 404);
  const outcome = String((await c.req.parseBody()).outcome ?? "success");
  t.status = outcome;
  // as with the real one: the signed webhook, then the browser comes back
  await signedWebhook(outcome === "success" ? "charge.success" : "charge.failed", {
    id: t.id,
    reference: t.reference,
    amount: t.amount,
    currency: "NGN",
  });
  return c.redirect(t.callback);
});
/** Resend's address, as far as a Worker needs it: the mail lands in the same mailbox the tests read. */
ps.post("/emails", async (c) => {
  const m = await c.req.json();
  emails.push({ ...m, idempotencyKey: c.req.header("idempotency-key") ?? "" });
  return c.json({ id: randomUUID() });
});
/** For the browser tests: a text's code. */
ps.get("/dev/texts", (c) => c.json(texts.filter((m) => m.to === c.req.query("to"))));
// ---- Google, as far as Ajo uses it: pick an address, come back with a code, swap the code for who you are ----
const googleCodes = new Map<string, string>();
ps.get("/google/auth", (c) => {
  const q = c.req.query();
  return c.html(`<!doctype html><title>Google stand-in</title><h1>Test Google</h1>
<form action="/google/approve"><input type="hidden" name="redirect_uri" value="${q.redirect_uri}"><input type="hidden" name="state" value="${q.state}">
<label>Email <input name="email" type="email" required></label> <button>Continue</button></form>`);
});
ps.get("/google/approve", (c) => {
  const q = c.req.query();
  const code = randomUUID();
  googleCodes.set(code, q.email ?? "");
  return c.redirect(`${q.redirect_uri}?code=${code}&state=${q.state}`);
});
ps.post("/google/token", async (c) => {
  const body = new URLSearchParams(await c.req.text());
  const address = googleCodes.get(body.get("code") ?? "");
  if (!address) return c.json({ error: "invalid_grant" }, 400);
  const claims = { sub: `sub-${address}`, email: address, email_verified: true, name: "Gabi Google" };
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return c.json({ id_token: `${part({ alg: "none" })}.${part(claims)}.x` });
});

/** For the browser tests, and for reading your code without an inbox. */
ps.get("/dev/emails", (c) => c.json(emails.filter((m) => m.to === c.req.query("to"))));
serve({ fetch: ps.fetch, port: PAYSTACK_PORT });

console.log(`\nAjo API       http://localhost:${API_PORT}  (docs at /docs)
Test checkout http://localhost:${PAYSTACK_PORT}
Postgres      localhost:${PG_PORT}, data in ${DATA_DIR}
Emails print here. Admin: ${cfg.ADMIN_EMAILS}\n`);

const stop = () => void pg.stop().finally(() => process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
