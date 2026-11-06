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
    /** Which ways to pay the checkout offers. Empty means all of them. */
    channels?: string[];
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
  /** A bank mandate: the member approves it at their bank, and Paystack then lets us charge it like a card. */
  initializeMandate(p: { email: string; callbackUrl: string }): Promise<{ reference: string; redirectUrl: string }>;
  verifyMandate(reference: string): Promise<{ active: boolean; code: string | null; label: string }>;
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

/** SMS and WhatsApp. available is false until a provider account is connected: nothing pretends otherwise. */
export interface TextSender {
  readonly available: boolean;
  send(message: { to: string; channel: "sms" | "whatsapp"; text: string; idempotencyKey: string }): Promise<void>;
}

export interface PushAddress {
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface PushMessage {
  title: string;
  body: string;
  url?: string;
}
/** Phone notifications. available is false until keys are set: nothing pretends otherwise. */
export interface PushSender {
  readonly available: boolean;
  readonly publicKey: string | null;
  /** False means this phone has gone away for good, so forget it. */
  send(to: PushAddress, message: PushMessage): Promise<boolean>;
}

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}
/** Sign in with Google. available is false until a client id and secret are set. */
export interface GoogleSignIn {
  readonly available: boolean;
  authorizeUrl(p: { state: string; challenge: string; redirectUri: string }): string;
  exchange(p: { code: string; verifier: string; redirectUri: string }): Promise<GoogleProfile>;
}

export interface IdentityProvider {
  /** Pending means the answer comes later, by webhook. */
  verify(p: {
    email: string;
    firstName: string;
    lastName: string;
    bvn: string;
    bankCode: string;
    accountNumber: string;
    customerCode: string | null;
  }): Promise<{ status: "pending" | "verified" | "failed"; customerCode: string | null }>;
}
