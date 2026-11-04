import { randomUUID } from "node:crypto";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import type { Config } from "./config.js";
import type { JobName, Jobs, Kv, Mailer, Payments, Payouts } from "./ports.js";

export class RedisKv implements Kv {
  constructor(private r: Redis) {}
  get(k: string) {
    return this.r.get(k);
  }
  async set(k: string, v: string, ttl: number) {
    await this.r.set(k, v, "EX", ttl);
  }
  async del(k: string) {
    await this.r.del(k);
  }
  async hit(k: string, window: number) {
    const n = await this.r.incr(k);
    if (n === 1) await this.r.expire(k, window);
    return n;
  }
}

export const redisConnection = (url: string) => new Redis(url, { maxRetriesPerRequest: null });

export class BullJobs implements Jobs {
  private queues = new Map<string, Queue>();
  constructor(private connection: Redis) {}
  queue(name: string) {
    let q = this.queues.get(name);
    if (!q) {
      q = new Queue(name, { connection: this.connection });
      this.queues.set(name, q);
    }
    return q;
  }
  async enqueue(name: JobName, id: string, data: { id: string }) {
    await this.queue(name).add(name, data, {
      jobId: id.replaceAll(":", "_"), // BullMQ ids may not contain colons
      attempts: 8,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: { age: 86400 },
      removeOnFail: { age: 7 * 86400 },
    });
  }
}

export class ProviderError extends Error {}

export class Paystack implements Payments, Payouts {
  readonly needsRecipient = true;
  constructor(
    private secret: string,
    private base: string,
  ) {}
  private async call(method: string, path: string, body?: unknown) {
    let res: Response;
    try {
      res = await fetch(this.base + path, {
        method,
        signal: AbortSignal.timeout(15000),
        headers: { authorization: `Bearer ${this.secret}`, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch (e) {
      throw new ProviderError(`Paystack unreachable: ${(e as Error).message}`);
    }
    const json = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: any } | null;
    if (!res.ok || !json?.status) throw new ProviderError(`Paystack ${path} ${res.status}: ${json?.message ?? "bad response"}`);
    return json.data;
  }
  async initialize(p: Parameters<Payments["initialize"]>[0]) {
    const d = await this.call("POST", "/transaction/initialize", {
      email: p.email,
      amount: p.amountMinor,
      currency: "NGN",
      reference: p.reference,
      callback_url: p.callbackUrl,
      metadata: p.metadata,
    });
    return { authorizationUrl: d.authorization_url as string };
  }
  async verify(reference: string) {
    const d = await this.call("GET", `/transaction/verify/${encodeURIComponent(reference)}`);
    return { status: d.status as string, amountMinor: d.amount as number, currency: d.currency as string, reference: d.reference as string };
  }
  async createRecipient(p: { name: string; accountNumber: string; bankCode: string }) {
    const d = await this.call("POST", "/transferrecipient", { type: "nuban", name: p.name, account_number: p.accountNumber, bank_code: p.bankCode, currency: "NGN" });
    return d.recipient_code as string;
  }
  async transfer(p: Parameters<Payouts["transfer"]>[0]) {
    try {
      const d = await this.call("POST", "/transfer", { source: "balance", amount: p.amountMinor, recipient: p.recipientCode, reference: p.reference, reason: p.reason, currency: "NGN" });
      return { transferCode: d.transfer_code as string };
    } catch (e) {
      // a retry after a crash reuses the reference: if that transfer exists, it is this payout, not a new one
      const known = await this.call("GET", `/transfer/verify/${encodeURIComponent(p.reference)}`).catch(() => null);
      if (known && known.status !== "failed" && known.status !== "reversed") return { transferCode: known.transfer_code as string };
      throw e;
    }
  }
}

/** The Lead Map's "simulated provider": moves nothing, and says so. */
export class SimulatedPayouts implements Payouts {
  readonly needsRecipient = false;
  readonly transfers = new Map<string, string>();
  async createRecipient() {
    return `SIM_RCP_${randomUUID().slice(0, 8)}`;
  }
  async transfer(p: Parameters<Payouts["transfer"]>[0]) {
    // the same reference twice is one transfer, as with a real provider
    const code = this.transfers.get(p.reference) ?? `SIM_TRF_${randomUUID().slice(0, 8)}`;
    this.transfers.set(p.reference, code);
    return { transferCode: code };
  }
}

export class LogMailer implements Mailer {
  async send(m: Parameters<Mailer["send"]>[0]) {
    console.log(JSON.stringify({ level: "info", msg: "email", to: m.to, subject: m.subject, text: m.text }));
  }
}

export class ResendMailer implements Mailer {
  constructor(
    private key: string,
    private from: string,
  ) {}
  async send(m: Parameters<Mailer["send"]>[0]) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json", "idempotency-key": m.idempotencyKey.slice(0, 256) },
      body: JSON.stringify({ from: this.from, to: m.to, subject: m.subject, text: m.text }),
    });
    if (!res.ok) throw new Error(`email provider ${res.status}`);
  }
}

export const createMailer = (cfg: Config): Mailer =>
  cfg.EMAIL_PROVIDER === "resend" ? new ResendMailer(cfg.RESEND_API_KEY ?? "", cfg.EMAIL_FROM) : new LogMailer();
