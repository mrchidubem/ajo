import { COMMITMENT_VERSION } from "@ajo/shared";
import { createHmac, randomUUID } from "node:crypto";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import { buildContainer } from "../../src/container.js";
import { jobHandlers } from "../../src/job-handlers.js";
import { createPool } from "../../src/kernel/db.js";
import { createLogger } from "../../src/kernel/logger.js";
import { hashPassword } from "../../src/kernel/passwords.js";
import {
  FakeBreached,
  FakeGoogle,
  FakeIdentity,
  FakePaystack,
  FakePush,
  MemEmail,
  MemKeyValue,
  MemQueue,
  MemTexts,
  MemLive,
} from "./fakes.js";

export const PASSWORD = "correct-horse-battery-staple";
export const PAYSTACK_SECRET = "sk_test_ajo_webhook_secret";
export const APP_URL = "http://localhost:5173";
export const ADMIN_EMAIL = "admin@ajo.test";

const pool = () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("the harness's global setup did not run");
  return createPool(url);
};
let shared: ReturnType<typeof pool> | undefined;

export function daysFromNow(n: number) {
  const d = new Date(Date.now() + n * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

const hashes = new Map<string, string>();
/** Hashing is slow on purpose, and hundreds of tests share one password. */
const hashOf = async (password: string) => {
  const known = hashes.get(password);
  if (known) return known;
  const hash = await hashPassword(password);
  hashes.set(password, hash);
  return hash;
};

/** A fresh, empty database and fresh fakes. Every test gets its own world. */
/** What the app sends when someone joins: they agreed to the circle's terms, in this wording. */
export const AGREED = { agreed: true, version: COMMITMENT_VERSION };

export async function makeWorld(overrides: Record<string, string> = {}) {
  shared ??= pool();
  const db = shared;
  await db.query(`truncate users,sessions,circles,memberships,cycles,contributions,webhook_events,outbox,email_deliveries,
    audit_log,review_resolutions,reconcile_runs,ledger_entries,ledger_transactions,password_resets,support_reports cascade;
    delete from ledger_accounts where circle_id is not null;`);

  const cfg = loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    CSRF_SECRET: "x".repeat(40),
    DATA_KEY: "y".repeat(40),
    PAYSTACK_SECRET_KEY: PAYSTACK_SECRET,
    APP_URL,
    ADMIN_EMAILS: ADMIN_EMAIL,
    IDENTITY_REQUIRED: "off",
    ...overrides,
  });
  const kv = new MemKeyValue();
  const queue = new MemQueue();
  const email = new MemEmail();
  const live = new MemLive();
  const paystack = new FakePaystack();
  const breached = new FakeBreached();
  const texts = new MemTexts();
  const identity = new FakeIdentity();
  const push = new FakePush();
  const google = new FakeGoogle();
  const reported: unknown[] = [];
  const k = buildContainer(cfg, {
    db,
    kv,
    queue,
    email,
    payments: paystack,
    payouts: paystack,
    breached,
    texts,
    identity,
    push,
    google,
    log: createLogger("silent"),
    report: (e) => reported.push(e),
    live,
  });
  const app = createApp(k);
  const handlers = jobHandlers(k);

  class Client {
    // every cookie the server set, by name (the session, and a trusted device's key)
    jar = new Map<string, string>();
    get cookie() {
      return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    }
    set cookie(v: string) {
      this.jar.clear();
      for (const part of v.split(/;\s*/)) {
        const i = part.indexOf("=");
        if (i > 0 && part.slice(i + 1)) this.jar.set(part.slice(0, i), part.slice(i + 1));
      }
    }
    csrf = "";
    email = "";
    id = "";
    name = "";
    async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
      const res = await app.request(path, {
        method,
        headers: {
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
          ...(this.cookie ? { cookie: this.cookie } : {}),
          ...(this.csrf && method !== "GET" ? { "x-csrf-token": this.csrf } : {}),
          ...headers,
        },
        ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
      });
      const set = res.headers.get("set-cookie");
      for (const one of res.headers.getSetCookie()) {
        const pair = one.split(";")[0] ?? "";
        const i = pair.indexOf("=");
        const name = pair.slice(0, i);
        const value = pair.slice(i + 1);
        if (!value || /max-age=0/i.test(one)) this.jar.delete(name);
        else this.jar.set(name, value);
      }
      const text = await res.text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = text;
      }
      return { status: res.status, json, headers: res.headers, setCookie: set };
    }
    async refreshMe() {
      const me = await this.req("GET", "/api/v1/users/me");
      if (me.status !== 200) throw new Error(`me failed ${me.status}`);
      this.csrf = me.json.csrfToken;
      this.id = me.json.user.id;
      this.email = me.json.user.email;
      this.name = me.json.user.name;
      return me.json;
    }
    async signUp(
      name: string,
      address = `${name.toLowerCase().replace(/\W/g, "")}-${randomUUID().slice(0, 6)}@ajo.test`,
      password = PASSWORD,
    ) {
      await this.signUpWithCode(name, address);
      // most tests want an account with a password, with no email about it to count: set it straight in the table
      await db.query("update users set password_hash=$2 where id=$1", [this.id, await hashOf(password)]);
      return this;
    }
    /** The way a real person joins now: a name, an address and a code. No password. */
    async signUpWithCode(
      name: string,
      address = `${name.toLowerCase().replace(/\W/g, "")}-${randomUUID().slice(0, 6)}@ajo.test`,
    ) {
      const s = await this.req("POST", "/api/v1/auth/code", { name, email: address });
      if (s.status !== 201) throw new Error(`signup failed ${s.status} ${JSON.stringify(s.json)}`);
      const v = await this.req("POST", "/api/v1/auth/code/verify", {
        ticketId: s.json.ticketId,
        code: email.lastCodeFor(address),
      });
      if (v.status !== 200) throw new Error(`verify failed ${v.status} ${JSON.stringify(v.json)}`);
      await this.refreshMe();
      return this;
    }
    async signIn(address: string, password = PASSWORD) {
      const r = await this.req("POST", "/api/v1/auth/signin", { email: address, password });
      if (r.status === 200 && !r.json.twoStep) await this.refreshMe();
      return r;
    }
  }

  async function runningCircle(n: number, contributionMinor = 1_000_000, rules: object = { holdbackPct: 0 }) {
    const members: Client[] = [];
    for (let i = 0; i < n; i++) members.push(await new Client().signUp(`Member ${i + 1}`));
    const owner = members[0]!;
    const c = await owner.req("POST", "/api/v1/circles", {
      name: "Office circle",
      contributionMinor,
      frequency: "monthly",
      maxMembers: n,
      startsOn: daysFromNow(0),
      ...rules,
    });
    const circleId = c.json.id as string;
    const invite = await owner.req("POST", `/api/v1/circles/${circleId}/invites`);
    for (const m of members.slice(1)) {
      const a = await m.req("POST", `/api/v1/invites/${invite.json.token}/accept`, AGREED);
      if (a.status !== 200) throw new Error(`accept failed ${JSON.stringify(a.json)}`);
    }
    // new members join at the back; these circles run in the order people joined, as an owner would set it
    const o = await owner.req("PUT", `/api/v1/circles/${circleId}/order`, { userIds: members.map((m) => m.id) });
    if (o.status !== 200) throw new Error(`order failed ${JSON.stringify(o.json)}`);
    const s = await owner.req("POST", `/api/v1/circles/${circleId}/start`);
    if (s.status !== 200) throw new Error(`start failed ${JSON.stringify(s.json)}`);
    const d = await owner.req("GET", `/api/v1/circles/${circleId}`);
    return {
      members,
      owner,
      circleId,
      cycleId: d.json.current.id as string,
      cycles: d.json.cycles as { id: string; number: number }[],
    };
  }

  const sign = (raw: string) => createHmac("sha512", PAYSTACK_SECRET).update(raw).digest("hex");
  const webhook = (event: object, signature?: string) => {
    const raw = JSON.stringify(event);
    return new Client().req("POST", "/api/v1/webhooks/paystack", raw, {
      "x-paystack-signature": signature ?? sign(raw),
    });
  };

  /** Runs what the workers would, until nothing is left. Throws what a job throws, like a worker's retry would see. */
  async function drain() {
    for (;;) {
      await k.notifications.publishOutbox();
      const job = queue.jobs.shift();
      if (!job) return;
      await handlers[job.queue](job.payload.id);
    }
  }

  let chargeId = 1000;
  const chargeEvent = (reference: string, amount = 1_000_000) => ({
    event: "charge.success",
    data: { id: chargeId++, reference, amount, currency: "NGN" },
  });

  /** The member starts a payment and leaves it at Paystack's checkout. */
  async function startPayment(m: Client, cycleId: string, body: object = {}) {
    const r = await m.req("POST", `/api/v1/cycles/${cycleId}/contributions`, body, { "idempotency-key": randomUUID() });
    if (r.status !== 201) throw new Error(`pay failed ${r.status} ${JSON.stringify(r.json)}`);
    return r.json.reference as string;
  }
  /** The whole path: start, Paystack succeeds, the signed webhook arrives, the worker runs. */
  async function pay(m: Client, cycleId: string, body: object = {}) {
    const reference = await startPayment(m, cycleId, body);
    const charge = paystack.charges.get(reference)!;
    charge.status = "success";
    const event = chargeEvent(reference, charge.amountMinor);
    const r = await webhook(event);
    if (r.status !== 200) throw new Error(`webhook failed ${r.status}`);
    await drain();
    return { reference, event };
  }

  const one = async <T = any>(sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0] as T;
  const count = async (sql: string, params: unknown[] = []) => Number((await db.query(sql, params)).rows[0].n);
  const paidCount = (cycleId: string) =>
    count("select count(*) as n from contributions where cycle_id=$1 and status='paid'", [cycleId]);
  const cycleStatus = async (cycleId: string) =>
    (await one("select status from cycles where id=$1", [cycleId])).status as string;
  const auditCount = (action: string) => count("select count(*) as n from audit_log where action=$1", [action]);
  /** Every ledger transaction balances, and the pool is what the entries say it is. */
  const pool_ = async (circleId: string) => {
    const r = await one(
      "select coalesce(-sum(e.amount_minor),0)::bigint as b from ledger_entries e join ledger_accounts a on a.id=e.account_id where a.kind='circle_pool' and a.circle_id=$1",
      [circleId],
    );
    return r.b as number;
  };
  /** Opens every pooled connection, so concurrent work really overlaps instead of queueing for one. */
  const warmPool = async () => {
    await Promise.all(Array.from({ length: 10 }, () => db.query("select pg_sleep(0.05)")));
  };
  const admin = async () => new Client().signUp("The Admin", ADMIN_EMAIL);

  return {
    cfg,
    db,
    k,
    live,
    app,
    kv,
    queue,
    email,
    paystack,
    breached,
    texts,
    identity,
    push,
    google,
    reported,
    handlers,
    Client,
    runningCircle,
    sign,
    webhook,
    drain,
    chargeEvent,
    startPayment,
    pay,
    one,
    count,
    paidCount,
    cycleStatus,
    auditCount,
    poolBalance: pool_,
    admin,
    warmPool,
  };
}
export type World = Awaited<ReturnType<typeof makeWorld>>;
