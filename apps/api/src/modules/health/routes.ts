import type { Db } from "../../kernel/db.js";
import { RouteTable } from "../../kernel/http.js";
import type { JobQueue } from "../../kernel/ports.js";

export function healthRoutes(db: Db, queue: JobQueue) {
  return new RouteTable()
    .add({
      method: "get",
      path: "/health/live",
      summary: "The process is up",
      guard: "public",
      handle: (c) => c.json({ status: "ok" }),
    })
    .add({
      method: "get",
      path: "/health/ready",
      summary: "PostgreSQL and Redis can both be reached. 503 if not",
      guard: "public",
      handle: async (c) => {
        const [pg, redis] = await Promise.allSettled([db.query("select 1"), queue.ping()]);
        const status = {
          db: pg.status === "fulfilled" ? "ok" : "down",
          redis: redis.status === "fulfilled" ? "ok" : "down",
        };
        const ready = status.db === "ok" && status.redis === "ok";
        return c.json({ status: ready ? "ok" : "unavailable", ...status }, ready ? 200 : 503);
      },
    });
}
