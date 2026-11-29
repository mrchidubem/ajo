import { AsyncLocalStorage } from "node:async_hooks";
import type { Hono } from "hono";
import { createApp } from "./app.js";
import { type Config, loadConfig } from "./config.js";
import { buildContainer, type Container } from "./container.js";
import { dueNow, jobHandlers, SCHEDULES } from "./job-handlers.js";
import { createPool, type Db } from "./kernel/db.js";
import { createLogger } from "./kernel/logger.js";
import { CloudflareLive, type RoomNamespace } from "./kernel/adapters-live.js";
import { type LiveEvent, readTyping, useLivePass } from "./kernel/live.js";
import { PgKeyValue } from "./kernel/pg-key-value.js";
import { JobPayload, type JobQueue, type QueueName } from "./kernel/ports.js";
import { providerEdges } from "./kernel/provider-edges.js";

// The Cloudflare door. The same app, services and rules as server.ts and jobs.ts: only the edges differ.
// server.ts + jobs.ts = Node, with Redis and BullMQ. This file = Workers, with Queues, Cron and Postgres for codes.

type JobMessage = { queue: QueueName; payload: unknown };
type Env = {
  HYPERDRIVE: { connectionString: string };
  JOBS: { send(message: JobMessage): Promise<void> };
  /** One live room per circle, for the chat: a Durable Object that sleeps while nobody speaks. */
  ROOMS: RoomNamespace;
  LOG_LEVEL?: string;
};
type Ctx = { waitUntil(p: Promise<unknown>): void };
type Batch = { messages: { body: JobMessage; ack(): void; retry(o?: { delaySeconds?: number }): void }[] };

/** One database pool per event, because Workers can't share a connection between requests. The rest lives once per isolate. */
const pools = new AsyncLocalStorage<Db>();
const db = {
  query: (...args: unknown[]) =>
    (pools.getStore() as unknown as { query: (...a: unknown[]) => unknown }).query(...args),
  connect: () => pools.getStore()!.connect(),
} as unknown as Db;

class CloudflareJobs implements JobQueue {
  constructor(private readonly env: Env) {}
  /** Cloudflare has no job ids, so handlers are what make a repeat harmless: each one claims, locks or checks first. */
  async enqueue(queue: QueueName, _jobId: string, payload: JobPayload) {
    await this.env.JOBS.send({ queue, payload });
  }
  async ping() {}
}

// ---- The room itself: Cloudflare's hibernation API keeps sockets open while the object sleeps ----
type Socket = {
  send(text: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(v: unknown): void;
  deserializeAttachment(): unknown;
};
type RoomState = { acceptWebSocket(ws: Socket, tags?: string[]): void; getWebSockets(tag?: string): Socket[] };
declare const WebSocketPair: new () => { 0: Socket; 1: Socket };

export class CircleRoom {
  constructor(private readonly state: RoomState) {}

  async fetch(request: Request) {
    const url = new URL(request.url);
    if (url.pathname === "/publish") {
      const { event, to } = (await request.json()) as { event: LiveEvent; to: string[] };
      const text = JSON.stringify(event);
      const sockets = to.length ? to.flatMap((id) => this.state.getWebSockets(id)) : this.state.getWebSockets();
      for (const ws of sockets) this.trySend(ws, text);
      return new Response("ok");
    }
    // a socket for someone the worker has already checked (their pass): the header names them
    const userId = request.headers.get("x-live-user") ?? "";
    if (!userId) return new Response("missing guest", { status: 400 });
    const pair = new WebSocketPair();
    this.state.acceptWebSocket(pair[1], [userId]);
    pair[1].serializeAttachment({ userId });
    this.presence();
    return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit & { webSocket: Socket });
  }

  webSocketMessage(ws: Socket, message: string | ArrayBuffer) {
    const typing = readTyping(message);
    if (!typing) return;
    const { userId } = ws.deserializeAttachment() as { userId: string };
    const text = JSON.stringify({ kind: "typing", userId, ...typing });
    // typing in a private chat reaches only that person; in the group, everyone else
    const to = typing.to ? this.state.getWebSockets(typing.to) : this.state.getWebSockets();
    for (const other of to) if (other !== ws) this.trySend(other, text);
  }

  webSocketClose(ws: Socket, code: number) {
    try {
      ws.close(code === 1005 ? 1000 : code);
    } catch {}
    this.presence(ws);
  }

  webSocketError(ws: Socket) {
    this.presence(ws);
  }

  private presence(leaving?: Socket) {
    const open = this.state.getWebSockets().filter((ws) => ws !== leaving);
    const online = [...new Set(open.map((ws) => (ws.deserializeAttachment() as { userId: string }).userId))];
    const text = JSON.stringify({ kind: "presence", online });
    for (const ws of open) this.trySend(ws, text);
  }

  private trySend(ws: Socket, text: string) {
    try {
      ws.send(text);
    } catch {}
  }
}

let booted: { k: Container; app: Hono<any>; cfg: Config; handlers: ReturnType<typeof jobHandlers> } | undefined;
function boot(env: Env) {
  if (booted) return booted;
  const cfg = loadConfig({
    NODE_ENV: "production",
    ...(env as unknown as Record<string, string>),
    DATABASE_URL: env.HYPERDRIVE.connectionString,
  });
  const log = createLogger(env.LOG_LEVEL ?? "info");
  const k = buildContainer(cfg, {
    ...providerEdges(cfg, (m) => log.info({ to: m.to, subject: m.subject }, "email (not sent: log provider)")),
    db,
    kv: new PgKeyValue(db),
    queue: new CloudflareJobs(env),
    live: new CloudflareLive(env.ROOMS),
    log,
    report: (error, requestId) => console.error("unexpected", requestId, error),
  });
  booted = { k, app: createApp(k) as Hono<any>, cfg, handlers: jobHandlers(k) };
  return booted;
}

/** Runs fn with its own pool, and closes the pool only after the work kept alive past the response has finished. */
function withPool<T>(env: Env, ctx: Ctx, fn: (later: (p: Promise<unknown>) => void) => Promise<T>) {
  const pool = createPool(env.HYPERDRIVE.connectionString, 5);
  const after: Promise<unknown>[] = [];
  return pools.run(pool, async () => {
    try {
      return await fn((p) => after.push(p));
    } finally {
      ctx.waitUntil(Promise.allSettled(after).finally(() => pool.end()));
    }
  });
}

export default {
  fetch(request: Request, env: Env, ctx: Ctx) {
    const { app, k } = boot(env);
    const url = new URL(request.url);
    // the chat's live room: the pass proves who it is, then the circle's room takes the socket
    if (url.pathname === "/api/v1/live") {
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket")
        return new Response("upgrade required", { status: 426 });
      return withPool(env, ctx, async () => {
        const guest = await useLivePass(k.kv, url.searchParams.get("pass"));
        if (!guest) return new Response("unknown pass", { status: 401 });
        const headers = new Headers(request.headers);
        headers.set("x-live-user", guest.userId);
        const room = env.ROOMS.get(env.ROOMS.idFromName(guest.circleId));
        return room.fetch(new Request("https://room/connect", { headers }));
      });
    }
    return withPool(env, ctx, async (later) => {
      const response = await app.fetch(request, env);
      // emails written by this request go out now, not at the next minute's sweep
      if (request.method !== "GET") later(k.notifications.publishOutbox().catch(() => {}));
      return response;
    });
  },

  /** One trigger, every minute. SCHEDULES says what is due, the same table the Node workers read. */
  scheduled(event: { scheduledTime: number }, env: Env, ctx: Ctx) {
    const { handlers, k } = boot(env);
    const at = new Date(event.scheduledTime);
    const due = SCHEDULES.filter((s) => dueNow(s, at));
    const run = withPool(env, ctx, async () => {
      for (const s of due) {
        try {
          await handlers[s.queue](s.id);
        } catch (e) {
          k.log.error({ job: s.name, err: (e as Error).message }, "scheduled job failed");
        }
      }
      await (k.kv as PgKeyValue).purge().catch(() => {});
    });
    ctx.waitUntil(run);
  },

  /** A failed job goes back on the queue. Cloudflare gives up after the retries in wrangler.jsonc. */
  queue(batch: Batch, env: Env, ctx: Ctx) {
    const { handlers, k } = boot(env);
    return withPool(env, ctx, async () => {
      for (const message of batch.messages) {
        try {
          const payload = JobPayload.parse(message.body.payload);
          const result = await handlers[message.body.queue](payload.id);
          k.log.info({ queue: message.body.queue, id: payload.id, result }, "job done");
          message.ack();
        } catch (e) {
          k.log.error({ queue: message.body.queue, err: (e as Error).message }, "job failed");
          message.retry({ delaySeconds: 30 });
        }
      }
    });
  },
};
