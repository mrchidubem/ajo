import { Queue, Worker } from "bullmq";
import { nightlyReconcile, payoutCycle, payoutSweep, processPaystackEvent, publishOutbox, sendEmail, sendReminders, sweepEvents } from "./jobs.js";
import { buildDeps } from "./main.js";

// The worker process: consumes queues and owns the schedules. Job schedulers are stored in Redis,
// so running several workers still fires each schedule once, not once per server.
const { deps, redis } = buildDeps();
const connection = redis;
const log = (o: object) => console.log(JSON.stringify({ level: "info", ...o }));

new Worker("paystack-event", (j) => processPaystackEvent(deps, j.data.id), { connection, concurrency: 5 });
new Worker("payout", (j) => payoutCycle(deps, j.data.id), { connection, concurrency: 2 });
new Worker("email", (j) => sendEmail(deps, j.data.id), { connection, concurrency: 5 });

const tasks: Record<string, () => Promise<unknown>> = {
  "publish-outbox": () => publishOutbox(deps),
  "sweep-events": () => sweepEvents(deps),
  "payout-sweep": () => payoutSweep(deps),
  reminders: () => sendReminders(deps),
  reconcile: () => nightlyReconcile(deps),
};
const scheduler = new Queue("schedule", { connection });
await scheduler.upsertJobScheduler("publish-outbox", { every: 5_000 });
await scheduler.upsertJobScheduler("sweep-events", { every: 60_000 });
await scheduler.upsertJobScheduler("payout-sweep", { pattern: "0 6 * * *", tz: "Africa/Lagos" });
await scheduler.upsertJobScheduler("reminders", { pattern: "0 8 * * *", tz: "Africa/Lagos" });
await scheduler.upsertJobScheduler("reconcile", { pattern: "0 2 * * *", tz: "Africa/Lagos" });
new Worker("schedule", async (j) => {
  const out = await tasks[j.name]?.();
  if (j.name !== "publish-outbox" && j.name !== "sweep-events") log({ msg: "scheduled job", job: j.name, out });
}, { connection });

log({ msg: "worker started" });
