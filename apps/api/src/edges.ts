import * as Sentry from "@sentry/node";
import { Redis } from "ioredis";
import type { Config } from "./config.js";
import type { Edges } from "./container.js";
import { BullJobQueue, RedisKeyValue } from "./kernel/adapters-node.js";
import { createPool } from "./kernel/db.js";
import { createLogger } from "./kernel/logger.js";
import { providerEdges } from "./kernel/provider-edges.js";

/** The real outside world. Two Redis connections, because the two uses need opposite failure behaviour. */
export function productionEdges(cfg: Config) {
  const log = createLogger(cfg.NODE_ENV === "production" ? "info" : "debug");
  // for requests: fail fast, so auth can answer 503 instead of hanging
  const redis = new Redis(cfg.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
  // for BullMQ, which requires null here: its blocking commands wait for a reconnect
  const queueRedis = new Redis(cfg.REDIS_URL, { maxRetriesPerRequest: null });
  for (const r of [redis, queueRedis]) r.on("error", (e) => log.warn({ err: e.message }, "redis error"));

  const queue = new BullJobQueue(queueRedis);
  const edges: Edges = {
    ...providerEdges(cfg, (m) => log.info({ to: m.to, subject: m.subject }, "email (not sent: log provider)")),
    db: createPool(cfg.DATABASE_URL),
    kv: new RedisKeyValue(redis),
    queue,
    log,
    report: (error, requestId) => {
      Sentry.captureException(error, { tags: requestId ? { requestId } : {} });
    },
  };
  return {
    edges,
    queueRedis,
    /** Closes everything in the order that lets running work finish. */
    async close() {
      await queue.close();
      await edges.db.end();
      redis.disconnect();
      queueRedis.disconnect();
      await Sentry.close(2000);
    },
  };
}
