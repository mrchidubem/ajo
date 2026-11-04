import type { Config } from "./config.js";
import type { Db } from "./db.js";

// Ports: what the app needs from the outside world. Real adapters live in adapters.ts.
export interface Kv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  /** adds one and returns the new count; the window starts at the first hit */
  hit(key: string, windowSeconds: number): Promise<number>;
}
export type JobName = "paystack-event" | "payout" | "email";
export interface Jobs {
  /** the same id twice is one job */
  enqueue(name: JobName, id: string, data: { id: string }): Promise<void>;
}
export interface Mailer {
  send(m: { to: string; subject: string; text: string; idempotencyKey: string }): Promise<void>;
}
export interface Payments {
  initialize(p: { email: string; amountMinor: number; reference: string; callbackUrl: string; metadata: Record<string, string> }): Promise<{ authorizationUrl: string }>;
  verify(reference: string): Promise<{ status: string; amountMinor: number; currency: string; reference: string }>;
}
export interface Payouts {
  readonly needsRecipient: boolean;
  createRecipient(p: { name: string; accountNumber: string; bankCode: string }): Promise<string>;
  transfer(p: { amountMinor: number; recipientCode: string | null; reference: string; reason: string }): Promise<{ transferCode: string }>;
}
export interface Deps {
  cfg: Config;
  db: Db;
  kv: Kv;
  jobs: Jobs;
  mailer: Mailer;
  payments: Payments;
  payouts: Payouts;
}
export const naira = (minor: number) => `NGN ${(minor / 100).toLocaleString("en-NG", { minimumFractionDigits: minor % 100 ? 2 : 0 })}`;
