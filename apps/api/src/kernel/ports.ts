import { z } from "zod";

// Ports: interfaces Ajo owns. Real adapters live in adapters.ts; tests give fakes for these, and only these.

export interface KeyValue {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  /** Adds one and returns the new count. The window starts at the first hit. */
  hit(key: string, windowSeconds: number): Promise<number>;
  ttl(key: string): Promise<number>;
}

export const QUEUES = ["paystack-events", "email", "payouts", "reminders", "maintenance"] as const;
export type QueueName = (typeof QUEUES)[number];

/** Job payloads are contracts too: a schema and a version. */
export const JobPayload = z.object({ v: z.literal(1), id: z.string().min(1), requestId: z.string().optional() });
export type JobPayload = z.infer<typeof JobPayload>;

export interface JobQueue {
  /** The same jobId twice is one job. */
  enqueue(queue: QueueName, jobId: string, payload: JobPayload): Promise<void>;
  /** Proves the queue's store can be reached, for /health/ready. */
  ping(): Promise<void>;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey: string;
}
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

export interface CardAuthorization {
  code: string;
  reusable: boolean;
  label: string;
}
export interface VerifiedCharge {
  status: string;
  amountMinor: number;
  feesMinor: number;
  currency: string;
  reference: string;
  authorization: CardAuthorization | null;
}
export interface PaymentProvider {
  initialize(p: {
    email: string;
    amountMinor: number;
    reference: string;
    callbackUrl: string;
    metadata: Record<string, string>;
  }): Promise<{ authorizationUrl: string }>;
  verify(reference: string): Promise<VerifiedCharge>;
  chargeAuthorization(p: {
    email: string;
    amountMinor: number;
    reference: string;
    authorizationCode: string;
    metadata: Record<string, string>;
  }): Promise<{ status: string }>;
  refund(reference: string): Promise<void>;
  /** References Paystack reports as successful in a period, for reconciliation. */
  listSuccessful(fromIso: string, toIso: string): Promise<string[]>;
}

export interface PayoutProvider {
  readonly needsRecipient: boolean;
  resolveAccount(p: { accountNumber: string; bankCode: string }): Promise<{ accountName: string }>;
  createRecipient(p: { name: string; accountNumber: string; bankCode: string }): Promise<string>;
  transfer(p: {
    amountMinor: number;
    recipientCode: string | null;
    reference: string;
    reason: string;
  }): Promise<{ transferCode: string }>;
  /** Ask before retrying: what does the provider know about this reference? */
  lookup(reference: string): Promise<{ transferCode: string; status: string } | null>;
}

export interface BreachedPasswords {
  isBreached(password: string): Promise<boolean>;
}
