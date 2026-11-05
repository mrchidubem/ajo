import { Queue } from "bullmq";
import type { Redis } from "ioredis";
import type { JobPayload, JobQueue, KeyValue, QueueName } from "./ports.js";

// Only the Node door uses these: Workers has no long-lived connections for them.

export class RedisKeyValue implements KeyValue {
  constructor(private readonly redis: Redis) {}
  get(key: string) {
    return this.redis.get(key);
  }
  async set(key: string, value: string, ttlSeconds: number) {
    await this.redis.set(key, value, "EX", ttlSeconds);
  }
  async del(key: string) {
    await this.redis.del(key);
  }
  async hit(key: string, windowSeconds: number) {
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, windowSeconds);
    return n;
  }
  ttl(key: string) {
    return this.redis.ttl(key);
  }
}

const JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: "exponential", delay: 2000 },
  removeOnComplete: { age: 86_400 },
  removeOnFail: { age: 7 * 86_400 },
} as const;

export class BullJobQueue implements JobQueue {
  private readonly queues = new Map<string, Queue>();
  constructor(private readonly connection: Redis) {}
  private queue(name: QueueName) {
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, { connection: this.connection });
      this.queues.set(name, q);
    }
    return q;
  }
  async enqueue(queue: QueueName, jobId: string, payload: JobPayload) {
    // BullMQ ids may not contain colons, and must not look like plain integers
    await this.queue(queue).add(queue, payload, { ...JOB_OPTIONS, jobId: `${queue}-${jobId.replaceAll(":", "_")}` });
  }
  async ping() {
    await this.connection.ping();
  }
  async close() {
    await Promise.all([...this.queues.values()].map((q) => q.close()));
  }
}
