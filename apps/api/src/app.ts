import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { ZodError } from "zod";
import type { Container } from "./container.js";
import { AppError, type ErrorCode, ProviderError, problem, statusOf } from "./kernel/errors.js";
import { type AppEnv, type Ctx, docsPage, openApi, zodFields } from "./kernel/http.js";
import { accountRoutes } from "./modules/account/routes.js";
import { adminRoutes } from "./modules/admin/routes.js";
import { buildGuards, clientIp } from "./modules/auth/guards.js";
import { authRoutes } from "./modules/auth/routes.js";
import { quickUnlockRoutes } from "./modules/auth/quick-unlock-routes.js";
import { cashRoutes } from "./modules/cash/routes.js";
import { circleRoutes } from "./modules/circles/routes.js";
import { contributionRoutes } from "./modules/contributions/routes.js";
import { disputeRoutes } from "./modules/disputes/routes.js";
import { healthRoutes } from "./modules/health/routes.js";
import { meRoutes } from "./modules/me/routes.js";
import { opsRoutes } from "./modules/ops/routes.js";
import { supportRoutes } from "./modules/support/routes.js";
import { trustRoutes } from "./modules/trust/routes.js";
import { turnRoutes } from "./modules/turns/routes.js";
import { userRoutes } from "./modules/users/routes.js";
import { webhookRoutes } from "./modules/webhooks/routes.js";
import { bareShell, inviteCard, withCard } from "./modules/circles/invite-page.js";
import { groupRoutes } from "./modules/group/routes.js";
import { pushRoutes } from "./modules/notifications/push-routes.js";

const BODY_LIMIT = 64 * 1024;
/** Only a dispute carries a picture of the payment. */
const DISPUTE_BODY_LIMIT = 512 * 1024;
/** A 2 MB file is about 2.7 MB as base64. */
const CHAT_FILE_BODY_LIMIT = 3 * 1024 * 1024;
const GENERAL_LIMIT_PER_MINUTE = 600;

/** What each named feature covers, for switching it off without a deploy. Money already moving is never on this list. */
const FEATURE_PATHS: Record<string, RegExp[]> = {
  swaps: [/\/swaps(\/|$)/],
  votes: [/\/votes(\/|$)/],
  disputes: [/\/disputes(\/|$)/],
  cash: [/\/cash(\/|$)/],
  messages: [/\/messages$/],
  goals: [/\/me\/goals/],
  records: [/\/me\/record\/links/, /\/records\//],
  texts: [/\/users\/me\/phone/],
  photos: [/\/photo/],
};

function answer(
  c: Ctx,
  code: ErrorCode,
  detail?: string,
  fields?: { path: string; message: string }[],
  retryAfter?: number,
) {
  const body = problem(code, c.get("requestId") ?? "unknown", detail, fields);
  return c.body(JSON.stringify(body), statusOf(code) as never, {
    "content-type": "application/problem+json",
    ...(retryAfter ? { "retry-after": String(retryAfter) } : {}),
  });
}

/** Middleware runs in the order written here: id, log, headers, CORS, size, rate, then each route's guards. */
export function createApp(k: Container) {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    const sent = c.req.header("x-request-id");
    const id = sent && /^[\w-]{8,64}$/.test(sent) ? sent : randomUUID();
    c.set("requestId", id);
    c.header("x-request-id", id);
    await next();
  });
  app.use("*", async (c, next) => {
    const started = Date.now();
    await next();
    k.ops.countRequest(c.res.status, Date.now() - started);
    // the path only: a query string or a body can carry a secret
    k.log.info(
      {
        requestId: c.get("requestId"),
        method: c.req.method,
        path: new URL(c.req.url).pathname,
        status: c.res.status,
        ms: Date.now() - started,
      },
      "request",
    );
  });
  // An invite is the one page the server touches: the words go into its head, because WhatsApp doesn't run scripts.
  // Before the headers below, because it is a page, with the website's own security headers, not an API answer.
  app.get("/invites/:token", async (c) => {
    const token = c.req.param("token");
    const path = `/invites/${encodeURIComponent(token)}`;
    const assets = (c.env as { ASSETS?: { fetch(r: Request): Promise<Response> } } | undefined)?.ASSETS;
    const shell = assets ? await assets.fetch(new Request(new URL("/", c.req.url))) : null;
    const html = shell?.ok ? await shell.text() : bareShell(`${k.cfg.APP_URL}${path}`);
    let invite: Awaited<ReturnType<typeof k.circles.inviteForCard>> = null;
    try {
      await k.rate.check(`invite-card:ip:${clientIp(c, k.cfg)}`, 240, 3600);
      invite = await k.circles.inviteForCard(token);
    } catch {
      // too many, or the database is having a moment: the page still opens, with the plain card
    }
    const headers = new Headers(shell?.ok ? shell.headers : undefined);
    headers.set("content-type", "text/html; charset=utf-8");
    headers.set("cache-control", "no-store");
    headers.delete("etag");
    headers.delete("content-length");
    return new Response(withCard(html, inviteCard(invite), k.cfg.APP_URL, path), { status: 200, headers });
  });
  app.use(
    "*",
    secureHeaders({
      referrerPolicy: "no-referrer",
      contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], styleSrc: ["'unsafe-inline'"] },
    }),
  );
  app.use(
    "/api/*",
    cors({
      origin: k.cfg.APP_URL,
      credentials: true,
      allowMethods: ["GET", "POST", "PUT", "OPTIONS"],
      allowHeaders: ["content-type", "x-csrf-token", "idempotency-key", "x-request-id"],
      exposeHeaders: ["x-request-id", "retry-after"],
      maxAge: 600,
    }),
  );
  const tooLarge = () => {
    throw new AppError("TOO_LARGE");
  };
  const smallBody = bodyLimit({ maxSize: BODY_LIMIT, onError: tooLarge });
  const disputeBody = bodyLimit({ maxSize: DISPUTE_BODY_LIMIT, onError: tooLarge });
  const chatFileBody = bodyLimit({ maxSize: CHAT_FILE_BODY_LIMIT, onError: tooLarge });
  app.use("*", (c, next) =>
    (/^\/api\/v1\/cycles\/[^/]+\/disputes$/.test(c.req.path)
      ? disputeBody
      : /^\/api\/v1\/circles\/[^/]+\/files$/.test(c.req.path)
        ? chatFileBody
        : smallBody)(c, next),
  );
  // a broad cap for every API route; webhooks are exempt because all of Paystack shares a few addresses.
  // Redis down must not take the app down here: the auth routes have their own limits, which fail closed.
  app.use("/api/*", async (c, next) => {
    if (!c.req.path.startsWith("/api/v1/webhooks/")) {
      try {
        await k.rate.check(`api:ip:${clientIp(c, k.cfg)}`, GENERAL_LIMIT_PER_MINUTE, 60);
      } catch (e) {
        if (e instanceof AppError && e.code === "RATE_LIMITED") throw e;
      }
    }
    await next();
    if (!c.res.headers.has("cache-control")) c.header("cache-control", "no-store");
  });

  const off = k.cfg.FEATURES_OFF.split(",")
    .map((f) => f.trim())
    .filter(Boolean);
  const blocked = off.flatMap((f) => FEATURE_PATHS[f] ?? []);
  if (blocked.length) {
    app.use("/api/*", async (c, next) => {
      if (blocked.some((p) => p.test(c.req.path))) throw new AppError("NOT_AVAILABLE");
      await next();
    });
  }

  const tables = [
    healthRoutes(k.db, k.queue),
    authRoutes(k.auth, k.rate, k.cfg),
    quickUnlockRoutes(k.quickUnlock, k.rate, k.cfg),
    userRoutes(k.users, k.rate),
    circleRoutes(k.circles, k.auth, k.rate, k.cfg),
    contributionRoutes(k.contributions, k.rate),
    webhookRoutes(k.webhooks),
    meRoutes(k.me),
    supportRoutes(k.support, k.rate),
    adminRoutes(k.admin),
    accountRoutes(k.account, k.rate),
    trustRoutes(k.trust, k.rate, k.cfg),
    turnRoutes(k.turns, k.rate),
    disputeRoutes(k.disputes, k.rate),
    cashRoutes(k.cash),
    opsRoutes(k.ops, k.cfg),
    groupRoutes(k.group, k.rate),
    pushRoutes(k.notifications),
  ];
  const guards = buildGuards(k.auth, k.cfg);
  for (const table of tables) table.mount(app, guards);

  let built: ReturnType<typeof openApi> | undefined;
  const doc = () => {
    built ??= openApi(tables);
    return built;
  };
  app.get("/openapi.json", (c) => c.json(doc()));
  app.get("/docs", (c) => c.html(docsPage(doc())));

  app.notFound((c) => answer(c, "NOT_FOUND"));
  app.onError((e, c) => {
    if (e instanceof AppError) return answer(c, e.code, e.detail, e.fields, e.retryAfterSeconds);
    if (e instanceof ZodError) return answer(c, "VALIDATION", undefined, zodFields(e));
    if (e instanceof ProviderError) {
      k.log.warn({ requestId: c.get("requestId"), err: e.message }, "provider error");
      return answer(c, "PROVIDER_UNAVAILABLE");
    }
    k.log.error({ requestId: c.get("requestId"), err: { message: e.message, stack: e.stack } }, "unexpected error");
    k.report(e, c.get("requestId"));
    return answer(c, "INTERNAL");
  });

  return app;
}
