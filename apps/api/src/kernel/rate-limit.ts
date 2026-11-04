import { AppError } from "./errors.js";
import type { KeyValue } from "./ports.js";

/** Counters in Redis. If Redis is down these fail closed: 503, never an unguarded sign-in. */
export class RateLimiter {
  constructor(private readonly kv: KeyValue) {}

  private async guarded<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError("UNAVAILABLE");
    }
  }

  /** Counts this attempt, and refuses it once the limit is passed. */
  check(key: string, max: number, windowSeconds: number) {
    return this.guarded(async () => {
      const n = await this.kv.hit(`rl:${key}`, windowSeconds);
      if (n > max) throw new AppError("RATE_LIMITED", undefined, undefined, await this.retryAfter(key, windowSeconds));
    });
  }

  /** For limits that only failures count: refuse if already over, without counting this attempt. */
  refuseIfOver(key: string, max: number, windowSeconds: number) {
    return this.guarded(async () => {
      const n = Number((await this.kv.get(`rl:${key}`)) ?? 0);
      if (n >= max) throw new AppError("RATE_LIMITED", undefined, undefined, await this.retryAfter(key, windowSeconds));
    });
  }
  recordFailure(key: string, windowSeconds: number) {
    return this.guarded(() => this.kv.hit(`rl:${key}`, windowSeconds));
  }
  clear(key: string) {
    return this.guarded(() => this.kv.del(`rl:${key}`));
  }

  private async retryAfter(key: string, fallback: number) {
    const ttl = await this.kv.ttl(`rl:${key}`);
    return ttl > 0 ? ttl : fallback;
  }
}
