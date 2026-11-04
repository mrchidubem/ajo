import "./instrument.js";
import { Queue, Worker } from "bullmq";
import { loadConfig } from "./config.js";
import { buildContainer } from "./container.js";
import { productionEdges } from "./edges.js";
import { SCHEDULES, jobHandlers } from "./job-handlers.js";
import { JobPayload, QUEUES } from "./kernel/ports.js";

// The only home of BullMQ workers. Runs as its own process, next to the API.
const cfg = loadConfig();
const { edges, queueRedis, close } = productionEdges(cfg);
const handlers = jobHandlers(buildContainer(cfg, edges));
const { log } = edges;

const workers = QUEUES.map((name) => {
  const worker = new Worker(
    name,
    async (job) => {
      const payload = JobPayload.parse(job.data); // a job from an older shape fails loudly, not silently
      log.info({ queue: name, id: payload.id, requestId: payload.requestId }, "job started");
      await handlers[name](payload.id);
    },
    { connection: queueRedis, concurrency: name === "email" ? 5 : 2 },
  );
  // failures stay visible: logged here and kept in Redis for 7 days (see the queue's job options)
  worker.on("failed", (job, e) => {
    log.error({ queue: name, id: job?.data?.id, attempts: job?.attemptsMade, err: e.message }, "job failed");
    edges.report(e, job?.data?.requestId);
  });
  return worker;
});

// upsert makes a restart, or a second worker, harmless
const schedulerQueues = new Map(QUEUES.map((name) => [name, new Queue(name, { connection: queueRedis })]));
for (const s of SCHEDULES) {
  await schedulerQueues
    .get(s.queue)!
    .upsertJobScheduler(s.name, s.every ? { every: s.every } : { pattern: s.pattern!, tz: "Africa/Lagos" }, {
      name: s.name,
      data: { v: 1, id: s.id } satisfies JobPayload,
      opts: {
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: { age: 3600 },
        removeOnFail: { age: 7 * 86_400 },
      },
    });
}
log.info({ queues: QUEUES, schedules: SCHEDULES.length }, "workers running");

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info({ signal }, "shutting down workers");
  setTimeout(() => process.exit(1), 30_000).unref();
  await Promise.all(workers.map((w) => w.close())); // lets the running job finish
  await Promise.all([...schedulerQueues.values()].map((q) => q.close()));
  await close();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
