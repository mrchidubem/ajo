import { serve } from "@hono/node-server";
import * as Sentry from "@sentry/node";
import { BullJobs, createMailer, Paystack, RedisKv, redisConnection, SimulatedPayouts } from "./adapters.js";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db.js";

export function buildDeps() {
  const cfg = loadConfig();
  if (cfg.SENTRY_DSN) Sentry.init({ dsn: cfg.SENTRY_DSN, environment: cfg.NODE_ENV });
  const redis = redisConnection(cfg.REDIS_URL);
  const paystack = new Paystack(cfg.PAYSTACK_SECRET_KEY, cfg.PAYSTACK_BASE_URL);
  return {
    redis,
    deps: {
      cfg,
      db: createDb(cfg.DATABASE_URL),
      kv: new RedisKv(redis),
      jobs: new BullJobs(redis),
      mailer: createMailer(cfg),
      payments: paystack,
      payouts: cfg.PAYOUT_PROVIDER === "paystack" ? paystack : new SimulatedPayouts(),
    },
  };
}

if (import.meta.url === `file:///${process.argv[1]?.replaceAll("\\", "/")}` || process.argv[1]?.endsWith("main.ts") || process.argv[1]?.endsWith("main.js")) {
  const { deps } = buildDeps();
  serve({ fetch: createApp(deps).fetch, port: deps.cfg.PORT }, (i) => console.log(JSON.stringify({ level: "info", msg: "api listening", port: i.port })));
}
