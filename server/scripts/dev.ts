// Local demo: a real PostgreSQL and the real API, with a Paystack stand-in you can click through.
// Redis is not needed here (in-process queue and store). Production uses main.ts and worker.ts with Redis.
// TEST TOOL ONLY: nothing in this file is imported by the app.
import { createHmac, randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import EmbeddedPostgres from "embedded-postgres";
import { Hono } from "hono";
import { LogMailer, Paystack, SimulatedPayouts } from "../src/adapters.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createDb, migrate } from "../src/db.js";
import { payoutCycle, processPaystackEvent, publishOutbox, sendEmail } from "../src/jobs.js";
import type { Deps, JobName, Jobs, Kv } from "../src/ports.js";

const API_PORT = Number(process.env.PORT ?? 8787);
const PAYSTACK_PORT = 8788;
const PG_PORT = 54329;
const SECRET = "sk_test_local_emulator";
const WEB = process.env.WEB_ORIGIN ?? "http://localhost:5173";

const dataDir = fileURLToPath(new URL("../.pgdata", import.meta.url));
const fresh = !existsSync(`${dataDir}/PG_VERSION`);
if (fresh) mkdirSync(dataDir, { recursive: true });
const pg = new EmbeddedPostgres({ databaseDir: dataDir, user: "ajo", password: "ajo", port: PG_PORT, persistent: true, onLog: () => {}, onError: () => {} });
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase("ajo");
const url = `postgres://ajo:ajo@localhost:${PG_PORT}/ajo`;
const db = createDb(url);
await migrate(db, fileURLToPath(new URL("../migrations", import.meta.url)));

class MemKv implements Kv {
  m = new Map<string, { v: string; exp: number }>();
  async get(k: string) {
    const x = this.m.get(k);
    return x && x.exp > Date.now() ? x.v : null;
  }
  async set(k: string, v: string, ttl: number) {
    this.m.set(k, { v, exp: Date.now() + ttl * 1000 });
  }
  async del(k: string) {
    this.m.delete(k);
  }
  async hit(k: string, w: number) {
    const x = this.m.get(k);
    const live = x && x.exp > Date.now();
    const n = (live ? Number(x.v) : 0) + 1;
    this.m.set(k, { v: String(n), exp: live ? x.exp : Date.now() + w * 1000 });
    return n;
  }
}
class InlineJobs implements Jobs {
  seen = new Set<string>();
  async enqueue(name: JobName, id: string, data: { id: string }) {
    const key = `${name}:${id}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    setTimeout(() => {
      const run = name === "paystack-event" ? processPaystackEvent(deps, data.id) : name === "payout" ? payoutCycle(deps, data.id) : sendEmail(deps, data.id);
      run.catch((e) => console.error("job failed", name, e));
    }, 300);
  }
}

const cfg = loadConfig({ DATABASE_URL: url, APP_SECRET: "local-dev-secret-local-dev-secret-0000", PAYSTACK_SECRET_KEY: SECRET, PAYSTACK_BASE_URL: `http://localhost:${PAYSTACK_PORT}`, WEB_ORIGIN: WEB, NODE_ENV: "development" } as never);
const paystack = new Paystack(cfg.PAYSTACK_SECRET_KEY, cfg.PAYSTACK_BASE_URL);
const deps: Deps = { cfg, db, kv: new MemKv(), jobs: new InlineJobs(), mailer: new LogMailer(), payments: paystack, payouts: new SimulatedPayouts() };
setInterval(() => void publishOutbox(deps).catch(() => {}), 2000);
serve({ fetch: createApp(deps).fetch, port: API_PORT });

// ---- the Paystack stand-in: the same HTTP contract the real adapter speaks ----
type Tx = { reference: string; amount: number; email: string; callback: string; status: string; id: number };
const txs = new Map<string, Tx>();
let nextId = 5000;
const ps = new Hono();
ps.post("/transaction/initialize", async (c) => {
  if (c.req.header("authorization") !== `Bearer ${SECRET}`) return c.json({ status: false, message: "Invalid key" }, 401);
  const b = await c.req.json();
  txs.set(b.reference, { reference: b.reference, amount: b.amount, email: b.email, callback: b.callback_url, status: "abandoned", id: nextId++ });
  return c.json({ status: true, data: { authorization_url: `http://localhost:${PAYSTACK_PORT}/checkout/${b.reference}`, reference: b.reference, access_code: randomUUID() } });
});
ps.get("/transaction/verify/:ref", (c) => {
  const t = txs.get(c.req.param("ref"));
  if (!t) return c.json({ status: false, message: "Not found" }, 404);
  return c.json({ status: true, data: { status: t.status, amount: t.amount, currency: "NGN", reference: t.reference } });
});
ps.get("/checkout/:ref", (c) => {
  const t = txs.get(c.req.param("ref"));
  if (!t) return c.text("Unknown payment", 404);
  return c.html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test checkout</title>
<body style="font:16px system-ui;background:#f5f5f7;display:grid;place-items:center;min-height:100vh;margin:0"><form method="post" style="background:#fff;padding:28px;border-radius:20px;width:320px;max-width:90vw">
<p style="margin:0;color:#8f4f00;font-size:13px">Local test checkout, not Paystack</p><h1 style="font-size:32px;margin:10px 0 4px">NGN ${(t.amount / 100).toLocaleString()}</h1><p style="margin:0 0 20px;color:#666;font-size:14px">${t.email}</p>
<button style="width:100%;min-height:48px;border:0;border-radius:999px;background:#0a5c49;color:#fff;font:600 16px system-ui;cursor:pointer">Pay with test card</button></form>`);
});
ps.post("/checkout/:ref", async (c) => {
  const t = txs.get(c.req.param("ref"));
  if (!t) return c.text("Unknown payment", 404);
  t.status = "success";
  const raw = JSON.stringify({ event: "charge.success", data: { id: t.id, reference: t.reference, amount: t.amount, currency: "NGN" } });
  // Paystack's webhook, signed the same way: HMAC-SHA512 of the raw body
  await fetch(`http://localhost:${API_PORT}/api/v1/webhooks/paystack`, { method: "POST", body: raw, headers: { "content-type": "application/json", "x-paystack-signature": createHmac("sha512", SECRET).update(raw).digest("hex") } });
  return c.redirect(t.callback);
});
serve({ fetch: ps.fetch, port: PAYSTACK_PORT });

console.log(`Ajo API http://localhost:${API_PORT}  |  test checkout :${PAYSTACK_PORT}  |  Postgres :${PG_PORT}`);
process.on("SIGINT", () => void pg.stop().finally(() => process.exit(0)));
