// The one part the tests can't cover: real Redis and real BullMQ, end to end.
// Proves a job really runs, the same id is one job, a failed job retries, keys expire and counters count.
// TEST TOOL ONLY. Run from apps/api, with REDIS_URL set: npx tsx scripts/redis-proof.ts
import { randomUUID } from "node:crypto";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { BullJobQueue, RedisKeyValue } from "../src/kernel/adapters-node.js";

const url = process.env.REDIS_URL;
if (!url) {
  console.error("Set REDIS_URL");
  process.exit(2);
}
const redis = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: true });
const queueRedis = new Redis(url, { maxRetriesPerRequest: null });
const kv = new RedisKeyValue(redis);
const queue = new BullJobQueue(queueRedis);
const run = randomUUID().slice(0, 8);
const checks: [string, boolean][] = [];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- key-value ----
const key = `proof:${run}`;
await kv.set(key, "hello", 1);
checks.push(["a value can be read back", (await kv.get(key)) === "hello"]);
await wait(1200);
checks.push(["a value expires when it should", (await kv.get(key)) === null]);
const counter = `proof:count:${run}`;
const hits = await Promise.all(Array.from({ length: 20 }, () => kv.hit(counter, 60)));
checks.push([
  "twenty hits at once count to twenty, each seen once",
  new Set(hits).size === 20 && Math.max(...hits) === 20,
]);
checks.push(["a window has a time limit", (await kv.ttl(counter)) > 0]);

// ---- the queue: the real worker settings, on the real "maintenance" queue name's shape ----
const seen: string[] = [];
let failedOnce = false;
const name = "email" as const;
const worker = new Worker(
  name,
  async (job) => {
    if (job.data.id === `fails-${run}` && !failedOnce) {
      failedOnce = true;
      throw new Error("first try fails on purpose");
    }
    seen.push(job.data.id);
  },
  { connection: queueRedis.duplicate({ maxRetriesPerRequest: null }) },
);
await queue.enqueue(name, `once-${run}`, { v: 1, id: `once-${run}` });
await queue.enqueue(name, `once-${run}`, { v: 1, id: `once-${run}` });
await queue.enqueue(name, `fails-${run}`, { v: 1, id: `fails-${run}` });
await queue.enqueue(name, `with:colon:${run}`, { v: 1, id: `with-colon-${run}` });
for (let i = 0; i < 40 && seen.length < 3; i++) await wait(500);
checks.push(["a job really runs", seen.includes(`once-${run}`)]);
checks.push(["the same job id twice is one job", seen.filter((x) => x === `once-${run}`).length === 1]);
checks.push(["a failed job is tried again, and then succeeds", failedOnce && seen.includes(`fails-${run}`)]);
checks.push(["an id with colons still works", seen.includes(`with-colon-${run}`)]);
await queue.ping();
checks.push(["the health check can reach it", true]);

// ---- a schedule ----
const scheduler = new Queue("maintenance", { connection: queueRedis.duplicate({ maxRetriesPerRequest: null }) });
await scheduler.upsertJobScheduler(`proof-${run}`, { every: 60_000 }, { name: "proof", data: { v: 1, id: "proof" } });
await scheduler.upsertJobScheduler(`proof-${run}`, { every: 60_000 }, { name: "proof", data: { v: 1, id: "proof" } });
const schedulers = await scheduler.getJobSchedulers();
checks.push(["a restart doesn't double a schedule", schedulers.filter((s) => s.key === `proof-${run}`).length === 1]);
await scheduler.removeJobScheduler(`proof-${run}`);

for (const [what, good] of checks) console.log(`${good ? "ok  " : "FAIL"} ${what}`);
await worker.close();
await scheduler.close();
await queue.close();
redis.disconnect();
queueRedis.disconnect();
process.exit(checks.every(([, good]) => good) ? 0 : 1);
