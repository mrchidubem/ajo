import { createHmac, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import { SimulatedPayouts } from "../src/adapters.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createDb, migrate, type Db } from "../src/db.js";
import { payoutCycle, processPaystackEvent, sendEmail } from "../src/jobs.js";
import type { Deps, JobName, Jobs, Kv, Mailer, Payments, Payouts } from "../src/ports.js";

// A real PostgreSQL, started once for the test run. Test tools below stand in only for the network edges.
let pgServer: EmbeddedPostgres | null = null;
export async function startPg() {
  const port = 54000 + Math.floor(Math.random() * 900);
  pgServer = new EmbeddedPostgres({ databaseDir: mkdtempSync(join(tmpdir(), "ajopg-")), user: "ajo", password: "ajo", port, persistent: false, onLog: () => {}, onError: () => {} });
  await pgServer.initialise();
  await pgServer.start();
  await pgServer.createDatabase("ajo_test");
  const url = `postgres://ajo:ajo@localhost:${port}/ajo_test`;
  const db = createDb(url);
  await migrate(db, fileURLToPath(new URL("../migrations", import.meta.url)));
  return { url, db };
}
export const stopPg = async () => pgServer?.stop();

export async function resetDb(db: Db) {
  await db.query(`alter table ledger_entries disable trigger user; alter table ledger_transactions disable trigger user; alter table audit_log disable trigger user;
    truncate users, sessions, circles, memberships, cycles, contributions, webhook_events, outbox, audit_log, ledger_entries, ledger_transactions cascade;
    delete from ledger_accounts where circle_id is not null;
    alter table ledger_entries enable trigger user; alter table ledger_transactions enable trigger user; alter table audit_log enable trigger user;`);
}

export class MemKv implements Kv {
  m = new Map<string, { v: string; exp: number }>();
  now = () => Date.now();
  private live(k: string) {
    const x = this.m.get(k);
    if (x && x.exp <= this.now()) {
      this.m.delete(k);
      return undefined;
    }
    return x;
  }
  async get(k: string) {
    return this.live(k)?.v ?? null;
  }
  async set(k: string, v: string, ttl: number) {
    this.m.set(k, { v, exp: this.now() + ttl * 1000 });
  }
  async del(k: string) {
    this.m.delete(k);
  }
  async hit(k: string, w: number) {
    const x = this.live(k);
    const n = Number(x?.v ?? 0) + 1;
    this.m.set(k, { v: String(n), exp: x?.exp ?? this.now() + w * 1000 });
    return n;
  }
}

export class MemJobs implements Jobs {
  seen = new Set<string>();
  queue: { name: JobName; id: string }[] = [];
  async enqueue(name: JobName, id: string, data: { id: string }) {
    const key = `${name}:${id}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.queue.push({ name, id: data.id });
  }
}

export class MemMailer implements Mailer {
  sent: { to: string; subject: string; text: string; idempotencyKey: string }[] = [];
  async send(m: MemMailer["sent"][number]) {
    this.sent.push(m);
  }
  codeFor(to: string) {
    const m = [...this.sent].reverse().find((x) => x.to === to);
    return /(\d{6})/.exec(m?.subject ?? "")?.[1] ?? "";
  }
}

export class FakePaystack implements Payments {
  charges = new Map<string, { amountMinor: number; status: string; currency: string }>();
  down = false;
  initCalls = 0;
  async initialize(p: Parameters<Payments["initialize"]>[0]) {
    this.initCalls++;
    if (this.down) {
      const { ProviderError } = await import("../src/adapters.js");
      throw new ProviderError("down");
    }
    this.charges.set(p.reference, { amountMinor: p.amountMinor, status: "abandoned", currency: "NGN" });
    return { authorizationUrl: `https://checkout.test/${p.reference}` };
  }
  async verify(reference: string) {
    const c = this.charges.get(reference);
    if (!c) throw new Error("unknown");
    return { ...c, reference };
  }
}

export const SECRET = "sk_test_ajo_webhook_secret";

export function makeWorld(db: Db, url: string) {
  const cfg = loadConfig({ DATABASE_URL: url, APP_SECRET: "x".repeat(40), PAYSTACK_SECRET_KEY: SECRET, NODE_ENV: "test", WEB_ORIGIN: "http://localhost:5173" } as never);
  const kv = new MemKv();
  const jobs = new MemJobs();
  const mailer = new MemMailer();
  const payments = new FakePaystack();
  const payouts: Payouts = new SimulatedPayouts();
  const deps: Deps = { cfg, db, kv, jobs, mailer, payments, payouts };
  const app = createApp(deps);

  class Client {
    cookie = "";
    csrf = "";
    email = "";
    id = "";
    async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
      const res = await app.request(path, {
        method,
        headers: { "content-type": "application/json", ...(this.cookie ? { cookie: this.cookie } : {}), ...(this.csrf && method !== "GET" ? { "x-csrf-token": this.csrf } : {}), ...headers },
        ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
      });
      const set = res.headers.get("set-cookie");
      if (set) this.cookie = set.split(";")[0] ?? "";
      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = text;
      }
      return { status: res.status, json, headers: res.headers };
    }
    async refreshMe() {
      const me = await this.req("GET", "/api/v1/users/me");
      this.csrf = me.json.csrfToken;
      this.id = me.json.user.id;
    }
    async signup(name: string, email = `${name.toLowerCase()}-${randomUUID().slice(0, 6)}@test.ng`, password = "correct-horse-battery") {
      this.email = email;
      const s = await this.req("POST", "/api/v1/auth/signup", { name, email, password });
      const v = await this.req("POST", "/api/v1/auth/verify", { ticket: s.json.ticket, code: mailer.codeFor(email) });
      if (v.status !== 201) throw new Error(`signup failed ${JSON.stringify(v.json)}`);
      await this.refreshMe();
      return this;
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  async function runningCircle(n: number, contributionMinor = 1_000_000) {
    const members: Client[] = [];
    for (let i = 0; i < n; i++) members.push(await new Client().signup(`Member${i + 1}`));
    const owner = members[0]!;
    const c = await owner.req("POST", "/api/v1/circles", { name: "Office circle", contributionMinor, frequency: "monthly", maxMembers: n, startsOn: today });
    const circleId = c.json.id as string;
    const inv = await owner.req("POST", `/api/v1/circles/${circleId}/invites`);
    for (const m of members.slice(1)) await m.req("POST", `/api/v1/invites/${inv.json.token}/accept`);
    await owner.req("POST", `/api/v1/circles/${circleId}/start`);
    const d = await owner.req("GET", `/api/v1/circles/${circleId}`);
    return { members, owner, circleId, cycleId: d.json.current.id as string };
  }

  const sign = (raw: string) => createHmac("sha512", SECRET).update(raw).digest("hex");
  const webhook = (ev: object, signature?: string) => {
    const raw = JSON.stringify(ev);
    return new Client().req("POST", "/api/v1/webhooks/paystack", raw, { "x-paystack-signature": signature ?? sign(raw) });
  };
  /** Runs queued jobs the way the worker does. */
  async function drain() {
    while (jobs.queue.length) {
      const j = jobs.queue.shift()!;
      if (j.name === "paystack-event") await processPaystackEvent(deps, j.id);
      if (j.name === "payout") await payoutCycle(deps, j.id);
      if (j.name === "email") await sendEmail(deps, j.id);
    }
  }
  let chargeId = 1000;
  /** A member pays: starts the payment, Paystack marks it successful and sends the signed webhook. */
  async function pay(m: Client, cycleId: string) {
    const r = await m.req("POST", `/api/v1/cycles/${cycleId}/contributions`, undefined, { "idempotency-key": randomUUID() });
    if (r.status !== 201) throw new Error(`pay failed ${r.status} ${JSON.stringify(r.json)}`);
    const reference = r.json.reference as string;
    payments.charges.get(reference)!.status = "success";
    const ev = { event: "charge.success", data: { id: chargeId++, reference, amount: payments.charges.get(reference)!.amountMinor, currency: "NGN" } };
    await webhook(ev);
    await drain();
    return { reference, ev };
  }
  return { deps, app, Client, kv, jobs, mailer, payments, payouts, runningCircle, webhook, drain, pay, sign, today };
}
