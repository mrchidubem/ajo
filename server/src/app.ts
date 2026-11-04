import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { hash as argonHash, verify as argonVerify } from "@node-rs/argon2";
import * as Sentry from "@sentry/node";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { z, ZodError, type ZodTypeAny } from "zod";
import { ProviderError } from "./adapters.js";
import { tx } from "./db.js";
import { poolBalance } from "./ledger.js";
import { docsHtml, openApi } from "./openapi.js";
import type { Deps } from "./ports.js";

export class ApiError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
type User = { id: string; name: string; email: string; recipient_code: string | null; account_number: string | null; bank_code: string | null };
type Env = { Variables: { rid: string; user: User; tokenHash: string } };

const COOKIE = "__Host-session";
const SESSION_DAYS = 30;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const sameText = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOr404 = (id: string | undefined) => {
  if (!id || !UUID.test(id)) throw new ApiError(404, "not_found", "Not found");
  return id;
};
const body = async <S extends ZodTypeAny>(c: Context, s: S): Promise<z.infer<S>> => s.parse(await c.req.json().catch(() => ({})));
// a real hash to compare against when the email is unknown, so timing does not reveal who has an account
const DUMMY_HASH = await argonHash("ajo-dummy-password-never-valid");

const email = z.string().trim().toLowerCase().email().max(254);
const password = z.string().min(10, "Use at least 10 characters").max(200);

export function addPeriod(date: string, frequency: string, n = 1) {
  const d = new Date(`${date}T00:00:00Z`);
  if (frequency === "weekly") d.setUTCDate(d.getUTCDate() + 7 * n);
  else {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + n);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  return d.toISOString().slice(0, 10);
}

export function createApp(deps: Deps) {
  const { cfg, db, kv, mailer, payments, payouts } = deps;
  const app = new Hono<Env>();

  const csrfFor = (tokenHash: string) => createHmac("sha256", cfg.APP_SECRET).update(`csrf:${tokenHash}`).digest("base64url");
  const ipOf = (c: Context) => (cfg.TRUST_PROXY === "1" ? (c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "unknown") : "direct");
  const limit = async (key: string, max: number, windowSeconds: number) => {
    if ((await kv.hit(`rl:${key}`, windowSeconds)) > max) throw new ApiError(429, "rate_limited", "Too many attempts. Please wait and try again.");
  };

  async function startSession(c: Context, userId: string) {
    const token = randomBytes(32).toString("base64url");
    await db.query("insert into sessions(token_hash,user_id,expires_at) values ($1,$2,now()+make_interval(days=>$3))", [sha256(token), userId, SESSION_DAYS]);
    setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: "Lax", path: "/", maxAge: SESSION_DAYS * 86400 });
  }

  const session = async (c: Context<Env>, next: () => Promise<void>) => {
    const token = getCookie(c, COOKIE);
    if (!token) throw new ApiError(401, "unauthenticated", "Please sign in");
    const tokenHash = sha256(token);
    const r = await db.query(
      `select u.id,u.name,u.email,u.recipient_code,u.account_number,u.bank_code from sessions s join users u on u.id=s.user_id
       where s.token_hash=$1 and s.revoked_at is null and s.expires_at>now()`,
      [tokenHash],
    );
    if (!r.rowCount) throw new ApiError(401, "unauthenticated", "Please sign in");
    c.set("user", r.rows[0]);
    c.set("tokenHash", tokenHash);
    if (c.req.method !== "GET" && !sameText(c.req.header("x-csrf-token") ?? "", csrfFor(tokenHash))) {
      throw new ApiError(403, "csrf", "Refresh the page and try again");
    }
    await next();
  };

  /** 404, not 403: a non-member must not learn the circle exists. */
  async function memberCircle(circleId: string, userId: string) {
    const r = await db.query(
      "select c.* from circles c join memberships m on m.circle_id=c.id and m.user_id=$2 where c.id=$1",
      [circleId, userId],
    );
    if (!r.rowCount) throw new ApiError(404, "not_found", "Circle not found");
    return r.rows[0];
  }
  async function ownedCircle(circleId: string, userId: string) {
    const circle = await memberCircle(circleId, userId);
    if (circle.owner_id !== userId) throw new ApiError(403, "not_owner", "Only the circle owner can do this");
    return circle;
  }

  app.use("*", async (c, next) => {
    const rid = randomUUID();
    c.set("rid", rid);
    c.header("x-request-id", rid);
    const start = Date.now();
    await next();
    if (cfg.NODE_ENV !== "test") console.log(JSON.stringify({ level: "info", rid, method: c.req.method, path: c.req.path, status: c.res.status, ms: Date.now() - start }));
  });
  app.use("*", secureHeaders({ strictTransportSecurity: "max-age=31536000; includeSubDomains" }));
  app.use("/api/*", cors({ origin: cfg.WEB_ORIGIN, credentials: true, allowHeaders: ["content-type", "x-csrf-token", "idempotency-key"], allowMethods: ["GET", "POST", "PUT", "OPTIONS"], maxAge: 600 }));

  app.onError((e, c) => {
    const rid = c.get("rid");
    if (e instanceof ApiError) return c.json({ error: { code: e.code, message: e.message, requestId: rid } }, e.status);
    if (e instanceof ZodError) {
      return c.json({ error: { code: "invalid_input", message: e.issues[0]?.message ?? "Invalid input", fields: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })), requestId: rid } }, 422);
    }
    if (e instanceof ProviderError) {
      console.error(JSON.stringify({ level: "error", rid, msg: e.message }));
      return c.json({ error: { code: "provider_unavailable", message: "The payment provider is unavailable. Please try again.", requestId: rid } }, 503);
    }
    console.error(JSON.stringify({ level: "error", rid, msg: (e as Error).message, stack: (e as Error).stack }));
    Sentry.captureException(e, { tags: { requestId: rid } });
    return c.json({ error: { code: "internal", message: "Something went wrong", requestId: rid } }, 500);
  });
  app.notFound((c) => c.json({ error: { code: "not_found", message: "Not found", requestId: c.get("rid") } }, 404));

  app.get("/health", async (c) => {
    await db.query("select 1");
    return c.json({ ok: true });
  });
  app.get("/openapi.json", (c) => c.json(openApi));
  app.get("/docs", (c) => {
    c.header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'");
    return c.html(docsHtml());
  });

  // ---- auth ----
  const originGuard = async (c: Context, next: () => Promise<void>) => {
    const origin = c.req.header("origin");
    if (origin && origin !== cfg.WEB_ORIGIN) throw new ApiError(403, "bad_origin", "Request refused");
    await next();
  };

  app.post("/api/v1/auth/signup", originGuard, async (c) => {
    const b = await body(c, z.object({ name: z.string().trim().min(1, "Enter your name").max(80), email, password }));
    await limit(`signup:email:${sha256(b.email)}`, 5, 3600);
    await limit(`signup:ip:${ipOf(c)}`, 30, 3600);
    const ticket = randomBytes(24).toString("base64url");
    const exists = await db.query("select 1 from users where email=$1", [b.email]);
    if (exists.rowCount) {
      // the same answer either way: sign-up must not reveal who has an account
      await mailer.send({ to: b.email, subject: "You already have an Ajo account", text: "Someone tried to sign up with this email. If it was you, sign in instead.", idempotencyKey: `exists-${ticket}` });
      return c.json({ ticket }, 201);
    }
    const code = String(randomInt(100000, 1000000));
    const passwordHash = await argonHash(b.password);
    await kv.set(`signup:${sha256(ticket)}`, JSON.stringify({ name: b.name, email: b.email, passwordHash, codeHash: sha256(`${ticket}:${code}`), tries: 0 }), 600);
    await mailer.send({ to: b.email, subject: `Your Ajo code is ${code}`, text: `Your Ajo sign-up code is ${code}. It expires in 10 minutes.`, idempotencyKey: `signup-${ticket}` });
    return c.json({ ticket }, 201);
  });

  app.post("/api/v1/auth/verify", originGuard, async (c) => {
    const b = await body(c, z.object({ ticket: z.string().min(1).max(100), code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") }));
    const key = `signup:${sha256(b.ticket)}`;
    const raw = await kv.get(key);
    const wrong = new ApiError(422, "bad_code", "That code is wrong or has expired");
    if (!raw) throw wrong;
    const t = JSON.parse(raw);
    if (!sameText(t.codeHash, sha256(`${b.ticket}:${b.code}`))) {
      t.tries += 1;
      if (t.tries >= 5) await kv.del(key);
      else await kv.set(key, JSON.stringify(t), 600);
      throw wrong;
    }
    await kv.del(key);
    const r = await db.query("insert into users(name,email,password_hash) values ($1,$2,$3) on conflict (email) do nothing returning id", [t.name, t.email, t.passwordHash]);
    if (!r.rowCount) throw wrong;
    await startSession(c, r.rows[0].id);
    return c.json({ ok: true }, 201);
  });

  app.post("/api/v1/auth/signin", originGuard, async (c) => {
    const b = await body(c, z.object({ email, password: z.string().min(1).max(200) }));
    const emailKey = `signin:email:${sha256(b.email)}`;
    await limit(emailKey, 5, 900);
    await limit(`signin:ip:${ipOf(c)}`, 60, 900);
    const r = await db.query("select id,password_hash from users where email=$1", [b.email]);
    const ok = await argonVerify(r.rows[0]?.password_hash ?? DUMMY_HASH, b.password);
    if (!r.rowCount || !ok) throw new ApiError(401, "bad_credentials", "Wrong email or password");
    await kv.del(`rl:${emailKey}`);
    await startSession(c, r.rows[0].id);
    return c.json({ ok: true });
  });

  app.post("/api/v1/auth/signout", session, async (c) => {
    await db.query("update sessions set revoked_at=now() where token_hash=$1", [c.get("tokenHash")]);
    deleteCookie(c, COOKIE, { secure: true, path: "/" });
    return c.json({ ok: true });
  });

  app.get("/api/v1/users/me", session, (c) => {
    const u = c.get("user");
    return c.json({
      user: { id: u.id, name: u.name, email: u.email, payoutAccount: u.account_number ? { bankCode: u.bank_code, last4: u.account_number.slice(-4) } : null },
      csrfToken: csrfFor(c.get("tokenHash")),
    });
  });

  app.put("/api/v1/users/me/payout-account", session, async (c) => {
    const b = await body(c, z.object({ bankCode: z.string().trim().regex(/^[0-9A-Za-z-]{3,12}$/, "Choose a bank"), accountNumber: z.string().trim().regex(/^\d{10}$/, "Enter the 10-digit account number") }));
    const u = c.get("user");
    const code = await payouts.createRecipient({ name: u.name, accountNumber: b.accountNumber, bankCode: b.bankCode });
    await db.query("update users set bank_code=$2, account_number=$3, recipient_code=$4 where id=$1", [u.id, b.bankCode, b.accountNumber, code]);
    return c.json({ ok: true });
  });

  // ---- circles ----
  app.post("/api/v1/circles", session, async (c) => {
    const b = await body(c, z.object({
      name: z.string().trim().min(1, "Give the circle a name").max(80),
      contributionMinor: z.number().int("Use whole kobo").positive("Enter an amount above 0").max(100_000_000_00),
      frequency: z.enum(["weekly", "monthly"]),
      maxMembers: z.number().int().min(2, "A circle needs at least 2 members").max(50),
      startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a start date").refine((d) => d >= new Date().toISOString().slice(0, 10), "The start date cannot be in the past"),
    }));
    const user = c.get("user");
    const id = await tx(db, async (q) => {
      const r = await q.query(
        "insert into circles(owner_id,name,contribution_minor,frequency,max_members,starts_on) values ($1,$2,$3,$4,$5,$6) returning id",
        [user.id, b.name, b.contributionMinor, b.frequency, b.maxMembers, b.startsOn],
      );
      await q.query("insert into memberships(circle_id,user_id,payout_position) values ($1,$2,1)", [r.rows[0].id, user.id]);
      await q.query("insert into audit_log(actor_id,action,target) values ($1,'circle.created',$2)", [user.id, r.rows[0].id]);
      return r.rows[0].id as string;
    });
    return c.json({ id }, 201);
  });

  app.get("/api/v1/circles", session, async (c) => {
    const uid = c.get("user").id;
    const r = await db.query(
      `select c.id,c.name,c.contribution_minor,c.frequency,c.max_members,c.status,c.starts_on,
        (select count(*)::int from memberships x where x.circle_id=c.id) as members,
        cy.id as cycle_id, cy.number as cycle_number, cy.due_on, ru.name as recipient_name, cy.recipient_id,
        (select count(*)::int from contributions p where p.cycle_id=cy.id and p.status='paid') as paid_count,
        exists(select 1 from contributions p where p.cycle_id=cy.id and p.user_id=$1 and p.status='paid') as i_paid
       from circles c join memberships m on m.circle_id=c.id and m.user_id=$1
       left join lateral (select * from cycles y where y.circle_id=c.id order by y.number desc limit 1) cy on true
       left join users ru on ru.id=cy.recipient_id
       order by c.created_at desc`,
      [uid],
    );
    return c.json({ circles: r.rows });
  });

  app.get("/api/v1/circles/:id", session, async (c) => {
    const id = idOr404(c.req.param("id"));
    const me = c.get("user");
    const circle = await memberCircle(id, me.id);
    const cycles = (await db.query(
      `select y.id,y.number,y.due_on,y.status,y.recipient_id,y.paid_out_at,u.name as recipient_name from cycles y join users u on u.id=y.recipient_id
       where y.circle_id=$1 order by y.number`, [id])).rows;
    // the cycle in play: the first one not yet paid out, otherwise the last
    const current = cycles.find((y) => y.status !== "paid_out") ?? cycles.at(-1) ?? null;
    const members = (await db.query(
      `select m.user_id,u.name,m.payout_position,m.joined_at,
        coalesce((select p.status from contributions p where p.cycle_id=$2 and p.user_id=m.user_id order by (p.status='paid') desc, p.created_at desc limit 1),'unpaid') as status
       from memberships m join users u on u.id=m.user_id where m.circle_id=$1 order by m.payout_position`,
      [id, current?.id ?? null],
    )).rows;
    const today = new Date().toISOString().slice(0, 10);
    const paidCount = members.filter((m) => m.status === "paid").length;
    return c.json({
      circle: { ...circle, poolBalanceMinor: await poolBalance(db, id), isOwner: circle.owner_id === me.id },
      members: members.map((m) => ({ userId: m.user_id, name: m.name, position: m.payout_position, status: m.status, overdue: !!current && current.status === "open" && m.status !== "paid" && current.due_on < today })),
      cycles,
      current: current && { ...current, paidCount, memberCount: members.length, potMinor: circle.contribution_minor * members.length, myStatus: members.find((m) => m.user_id === me.id)?.status ?? "unpaid" },
    });
  });

  app.put("/api/v1/circles/:id/order", session, async (c) => {
    const id = idOr404(c.req.param("id"));
    const b = await body(c, z.object({ userIds: z.array(z.string().uuid()).min(2).max(50) }));
    const circle = await ownedCircle(id, c.get("user").id);
    if (circle.status !== "forming") throw new ApiError(422, "already_started", "The payout order is fixed once the circle starts");
    await tx(db, async (q) => {
      const cur = (await q.query("select user_id from memberships where circle_id=$1 for update", [id])).rows.map((r) => r.user_id as string).sort();
      if (cur.join() !== [...b.userIds].sort().join()) throw new ApiError(422, "bad_order", "The order must list every member once");
      for (const [i, uid] of b.userIds.entries()) await q.query("update memberships set payout_position=$3 where circle_id=$1 and user_id=$2", [id, uid, i + 1]);
    });
    return c.json({ ok: true });
  });

  app.post("/api/v1/circles/:id/start", session, async (c) => {
    const id = idOr404(c.req.param("id"));
    const user = c.get("user");
    await ownedCircle(id, user.id);
    await tx(db, async (q) => {
      const r = await q.query("select * from circles where id=$1 for update", [id]);
      const circle = r.rows[0];
      if (circle.status !== "forming") throw new ApiError(422, "already_started", "This circle has already started");
      const ms = (await q.query("select user_id from memberships where circle_id=$1 order by payout_position", [id])).rows;
      if (ms.length < 2) throw new ApiError(422, "too_few_members", "Invite at least one more member first");
      await q.query("update circles set status='running' where id=$1", [id]);
      await q.query("insert into cycles(circle_id,number,due_on,recipient_id) values ($1,1,$2,$3)", [id, circle.starts_on, ms[0].user_id]);
      await q.query("insert into audit_log(actor_id,action,target) values ($1,'circle.started',$2)", [user.id, id]);
    });
    return c.json({ ok: true });
  });

  // ---- invites: signed, expiring, no table needed ----
  const signInvite = (circleId: string, exp: number) => {
    const payload = Buffer.from(`${circleId}.${exp}`).toString("base64url");
    return `${payload}.${createHmac("sha256", cfg.APP_SECRET).update(`invite:${payload}`).digest("base64url")}`;
  };
  const readInvite = (token: string) => {
    const [payload, sig] = token.split(".");
    const bad = new ApiError(404, "bad_invite", "This invite is invalid or has expired");
    if (!payload || !sig) throw bad;
    const want = createHmac("sha256", cfg.APP_SECRET).update(`invite:${payload}`).digest("base64url");
    if (!sameText(sig, want)) throw bad;
    const [circleId, exp] = Buffer.from(payload, "base64url").toString().split(".");
    if (!circleId || Number(exp) < Date.now() / 1000) throw bad;
    return circleId;
  };

  app.post("/api/v1/circles/:id/invites", session, async (c) => {
    const id = idOr404(c.req.param("id"));
    const circle = await ownedCircle(id, c.get("user").id);
    if (circle.status !== "forming") throw new ApiError(422, "already_started", "This circle has already started");
    const token = signInvite(id, Math.floor(Date.now() / 1000) + 7 * 86400);
    return c.json({ token, url: `${cfg.WEB_ORIGIN}/join/${token}` }, 201);
  });

  app.get("/api/v1/invites/:token", session, async (c) => {
    const id = readInvite(c.req.param("token") ?? "");
    const r = await db.query(
      `select c.id,c.name,c.contribution_minor,c.frequency,c.max_members,c.status,c.starts_on,u.name as owner_name,
       (select count(*)::int from memberships m where m.circle_id=c.id) as members,
       exists(select 1 from memberships m where m.circle_id=c.id and m.user_id=$2) as already_member
       from circles c join users u on u.id=c.owner_id where c.id=$1`, [id, c.get("user").id]);
    if (!r.rowCount) throw new ApiError(404, "bad_invite", "This invite is invalid or has expired");
    return c.json({ circle: r.rows[0] });
  });

  app.post("/api/v1/invites/:token/accept", session, async (c) => {
    const id = readInvite(c.req.param("token") ?? "");
    const user = c.get("user");
    await tx(db, async (q) => {
      const r = await q.query("select status,max_members from circles where id=$1 for update", [id]);
      if (!r.rowCount) throw new ApiError(404, "bad_invite", "This invite is invalid or has expired");
      if (r.rows[0].status !== "forming") throw new ApiError(422, "already_started", "This circle has already started");
      const ms = (await q.query("select user_id,payout_position from memberships where circle_id=$1", [id])).rows;
      if (ms.some((m) => m.user_id === user.id)) throw new ApiError(409, "already_member", "You are already in this circle");
      if (ms.length >= r.rows[0].max_members) throw new ApiError(422, "circle_full", "This circle is full");
      const next = Math.max(0, ...ms.map((m) => m.payout_position as number)) + 1;
      await q.query("insert into memberships(circle_id,user_id,payout_position) values ($1,$2,$3)", [id, user.id, next]);
      await q.query("insert into audit_log(actor_id,action,target) values ($1,'circle.joined',$2)", [user.id, id]);
    });
    return c.json({ id }, 201);
  });

  // ---- paying a contribution (the IPODSPVEME walk in The Lead Map) ----
  app.post("/api/v1/cycles/:id/contributions", session, async (c) => {
    const cycleId = idOr404(c.req.param("id"));
    const user = c.get("user");
    const key = c.req.header("idempotency-key") ?? "";
    if (key.length < 8 || key.length > 128) throw new ApiError(422, "idempotency_key", "An Idempotency-Key header is required");
    const r = await db.query(
      `select y.status,y.circle_id,y.number,ci.contribution_minor,ci.name from cycles y join circles ci on ci.id=y.circle_id
       join memberships m on m.circle_id=ci.id and m.user_id=$2 where y.id=$1`, [cycleId, user.id]);
    if (!r.rowCount) throw new ApiError(404, "not_found", "Cycle not found");
    const cycle = r.rows[0];

    const answer = (row: { authorization_url: string; reference: string }) => c.json({ authorizationUrl: row.authorization_url, reference: row.reference }, 201);
    const prior = await db.query("select * from contributions where user_id=$1 and idempotency_key=$2", [user.id, key]);
    const paid = await db.query("select 1 from contributions where cycle_id=$1 and user_id=$2 and status='paid'", [cycleId, user.id]);
    if (prior.rowCount && prior.rows[0].cycle_id !== cycleId) throw new ApiError(422, "idempotency_key", "This key was used for another payment");
    if (paid.rowCount) throw new ApiError(409, "already_paid", "You have already paid for this cycle");
    if (cycle.status !== "open") throw new ApiError(422, "cycle_closed", "This cycle is not open for payment");

    let row: { id: string; reference: string; authorization_url: string | null; status: string };
    if (prior.rowCount) {
      row = prior.rows[0];
      if (row.status === "pending" && row.authorization_url) return answer(row as never);
      if (row.status === "failed") {
        const open = await db.query("select * from contributions where cycle_id=$1 and user_id=$2 and status='pending'", [cycleId, user.id]);
        if (open.rows[0]?.authorization_url) return answer(open.rows[0]);
        if (open.rowCount) throw new ApiError(409, "payment_in_progress", "A payment is already starting. Try again in a moment.");
        await db.query("update contributions set status='pending' where id=$1", [row.id]);
      }
    } else {
      const ins = await db.query(
        `insert into contributions(cycle_id,user_id,amount_minor,reference,idempotency_key) values ($1,$2,$3,$4,$5)
         on conflict do nothing returning *`,
        [cycleId, user.id, cycle.contribution_minor, `ajo_${randomUUID().replaceAll("-", "")}`, key],
      );
      if (!ins.rowCount) {
        // a payment is already under way for this member and cycle, from another tab: hand back the same one
        const open = await db.query("select * from contributions where cycle_id=$1 and user_id=$2 and status='pending'", [cycleId, user.id]);
        if (open.rows[0]?.authorization_url) return answer(open.rows[0]);
        throw new ApiError(409, "payment_in_progress", "A payment is already starting. Try again in a moment.");
      }
      row = ins.rows[0];
    }
    // the row is committed before Paystack is called, and no transaction is held open during the call
    try {
      const p = await payments.initialize({
        email: user.email,
        amountMinor: cycle.contribution_minor,
        reference: row.reference,
        callbackUrl: `${cfg.WEB_ORIGIN}/circles/${cycle.circle_id}?paid=${row.reference}`,
        metadata: { circle: cycle.name, cycle: String(cycle.number) },
      });
      await db.query("update contributions set authorization_url=$2 where id=$1", [row.id, p.authorizationUrl]);
      return c.json({ authorizationUrl: p.authorizationUrl, reference: row.reference }, 201);
    } catch (e) {
      await db.query("update contributions set status='failed' where id=$1", [row.id]);
      throw e;
    }
  });

  // ---- the webhook proves itself with its signature ----
  app.post("/api/v1/webhooks/paystack", async (c) => {
    const raw = await c.req.text();
    if (raw.length > 1_000_000) throw new ApiError(400, "too_large", "Too large");
    const want = createHmac("sha512", cfg.PAYSTACK_SECRET_KEY).update(raw).digest("hex");
    if (!sameText(c.req.header("x-paystack-signature") ?? "", want)) throw new ApiError(401, "bad_signature", "Bad signature");
    const ev = JSON.parse(raw) as { event?: string; data?: { id?: number | string; reference?: string } };
    const type = ev.event ?? "unknown";
    const eventId = `${type}:${ev.data?.id ?? ev.data?.reference ?? createHash("sha256").update(raw).digest("hex")}`;
    const r = await db.query(
      "insert into webhook_events(provider,event_id,type,payload) values ('paystack',$1,$2,$3) on conflict (provider,event_id) do nothing returning id",
      [eventId, type, raw],
    );
    // the row is the promise: if the queue is down, the sweep job finds the unprocessed row later
    if (r.rowCount) await deps.jobs.enqueue("paystack-event", r.rows[0].id, { id: r.rows[0].id }).catch((e) => console.error(JSON.stringify({ level: "error", msg: `enqueue failed: ${e.message}` })));
    return c.json({ ok: true });
  });

  // ---- statement ----
  const statement = async (circleId: string) =>
    (await db.query(
      `select t.created_at,t.kind,t.memo,t.reference,-e.amount_minor as amount_minor,
        sum(-e.amount_minor) over (order by t.created_at,e.id)::bigint as balance_minor
       from ledger_entries e join ledger_transactions t on t.id=e.transaction_id join ledger_accounts a on a.id=e.account_id
       where a.kind='circle_pool' and a.circle_id=$1 order by t.created_at,e.id`,
      [circleId],
    )).rows;

  app.get("/api/v1/circles/:id/statement", session, async (c) => {
    const id = idOr404(c.req.param("id"));
    await memberCircle(id, c.get("user").id);
    return c.json({ lines: await statement(id), balanceMinor: await poolBalance(db, id) });
  });

  app.get("/api/v1/circles/:id/statement.csv", session, async (c) => {
    const id = idOr404(c.req.param("id"));
    await memberCircle(id, c.get("user").id);
    const cell = (v: string) => `"${v.replaceAll('"', '""').replace(/^([=+\-@])/, "'$1")}"`;
    const rows = (await statement(id)).map((l) => [new Date(l.created_at).toISOString(), cell(l.memo), l.reference, (l.amount_minor / 100).toFixed(2), (l.balance_minor / 100).toFixed(2)].join(","));
    c.header("content-type", "text/csv; charset=utf-8");
    c.header("content-disposition", `attachment; filename="ajo-statement-${id.slice(0, 8)}.csv"`);
    return c.body(["date,description,reference,amount_ngn,balance_ngn", ...rows].join("\r\n"));
  });

  return app;
}
