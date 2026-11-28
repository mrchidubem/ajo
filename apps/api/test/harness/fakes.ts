import { randomUUID } from "node:crypto";
import type { LiveEvent, LiveRooms } from "../../src/kernel/live.js";
import { ProviderError } from "../../src/kernel/errors.js";
import type {
  BreachedPasswords,
  EmailMessage,
  EmailSender,
  GoogleProfile,
  GoogleSignIn,
  IdentityProvider,
  JobPayload,
  JobQueue,
  KeyValue,
  PaymentProvider,
  PayoutProvider,
  PushAddress,
  PushMessage,
  PushSender,
  QueueName,
  TextSender,
  VerifiedCharge,
} from "../../src/kernel/ports.js";

// Stand-ins for the network edge only. PostgreSQL is always real. The local demo reuses MemKeyValue.

export class MemKeyValue implements KeyValue {
  private readonly m = new Map<string, { v: string; exp: number }>();
  down = false;
  now = () => Date.now();
  private guard() {
    if (this.down) throw new Error("redis down");
  }
  private live(k: string) {
    const x = this.m.get(k);
    if (x && x.exp <= this.now()) {
      this.m.delete(k);
      return undefined;
    }
    return x;
  }
  async get(k: string) {
    this.guard();
    return this.live(k)?.v ?? null;
  }
  async set(k: string, v: string, ttl: number) {
    this.guard();
    this.m.set(k, { v, exp: this.now() + ttl * 1000 });
  }
  async del(k: string) {
    this.guard();
    this.m.delete(k);
  }
  async hit(k: string, windowSeconds: number) {
    this.guard();
    const x = this.live(k);
    const n = Number(x?.v ?? 0) + 1;
    this.m.set(k, { v: String(n), exp: x?.exp ?? this.now() + windowSeconds * 1000 });
    return n;
  }
  async ttl(k: string) {
    this.guard();
    const x = this.live(k);
    return x ? Math.ceil((x.exp - this.now()) / 1000) : -2;
  }
  keys() {
    return [...this.m.keys()];
  }
  raw(k: string) {
    return this.m.get(k)?.v;
  }
}

export class MemQueue implements JobQueue {
  private readonly seen = new Set<string>();
  jobs: { queue: QueueName; payload: JobPayload }[] = [];
  down = false;
  async enqueue(queue: QueueName, jobId: string, payload: JobPayload) {
    if (this.down) throw new Error("queue down");
    const key = `${queue}:${jobId}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.jobs.push({ queue, payload });
  }
  async ping() {
    if (this.down) throw new Error("queue down");
  }
}

export class MemEmail implements EmailSender {
  sent: EmailMessage[] = [];
  down = false;
  async send(m: EmailMessage) {
    if (this.down) throw new ProviderError("email down");
    // the real provider honours the idempotency key: the same key twice is one email
    if (!this.sent.some((x) => x.idempotencyKey === m.idempotencyKey)) this.sent.push(m);
  }
  to(address: string) {
    return this.sent.filter((m) => m.to === address);
  }
  lastCodeFor(address: string) {
    return /\b(\d{6})\b/.exec(this.to(address).at(-1)?.subject ?? "")?.[1] ?? "";
  }
}

export class FakeBreached implements BreachedPasswords {
  bad = new Set<string>();
  async isBreached(p: string) {
    return this.bad.has(p);
  }
}

type Charge = { amountMinor: number; status: string; currency: string; feesMinor: number; reusable: boolean };

/** Paystack at the HTTP level: the same answers, kept in memory, with switches to make it misbehave. */
export class FakePaystack implements PaymentProvider, PayoutProvider {
  needsRecipient = false;
  charges = new Map<string, Charge>();
  initializeCalls = 0;
  chargeCalls = 0;
  refunds: string[] = [];
  paymentsDown = false;
  verifyDown = false;
  feeMinor = 0;
  reusableCards = false;
  lastChannels: string[] | undefined;
  /** What the next card charge answers: a status, or "unanswered" for a timeout after the money moved. */
  chargeAnswer: "success" | "failed" | "unanswered" = "success";

  private guard(flag: boolean) {
    if (flag) throw new ProviderError("Paystack unreachable: fake outage");
  }
  async initialize(p: Parameters<PaymentProvider["initialize"]>[0]) {
    this.initializeCalls++;
    this.lastChannels = p.channels;
    this.guard(this.paymentsDown);
    this.charges.set(p.reference, {
      amountMinor: p.amountMinor,
      status: "abandoned",
      currency: "NGN",
      feesMinor: this.feeMinor,
      reusable: this.reusableCards,
    });
    return { authorizationUrl: `https://checkout.test/${p.reference}` };
  }
  async verify(reference: string): Promise<VerifiedCharge> {
    this.guard(this.verifyDown);
    const c = this.charges.get(reference);
    if (!c) throw new ProviderError("Paystack /transaction/verify 404: not found");
    return {
      status: c.status,
      amountMinor: c.amountMinor,
      feesMinor: c.feesMinor,
      currency: c.currency,
      reference,
      authorization: { code: "AUTH_secret_card_code", reusable: c.reusable, label: "VISA •••• 4081, expires 12/30" },
    };
  }
  async chargeAuthorization(p: Parameters<PaymentProvider["chargeAuthorization"]>[0]) {
    this.chargeCalls++;
    const moved = this.chargeAnswer !== "failed";
    this.charges.set(p.reference, {
      amountMinor: p.amountMinor,
      status: moved ? "success" : "failed",
      currency: "NGN",
      feesMinor: this.feeMinor,
      reusable: true,
    });
    if (this.chargeAnswer === "unanswered") throw new ProviderError("Paystack unreachable: timed out");
    return { status: this.chargeAnswer };
  }
  mandates = new Map<string, { active: boolean }>();
  async initializeMandate() {
    this.guard(this.paymentsDown);
    const reference = `mandate_${randomUUID().slice(0, 8)}`;
    this.mandates.set(reference, { active: false });
    return { reference, redirectUrl: `https://bank.test/${reference}` };
  }
  async verifyMandate(reference: string) {
    this.guard(this.verifyDown);
    return {
      active: this.mandates.get(reference)?.active === true,
      code: "AUTH_secret_mandate_code",
      label: "Direct debit, GTBank •••• 6789",
    };
  }
  async refund(reference: string) {
    this.guard(this.paymentsDown);
    this.refunds.push(reference);
  }
  async listSuccessful() {
    return [...this.charges.entries()].filter(([, c]) => c.status === "success").map(([r]) => r);
  }

  // ---- transfers ----
  transfers = new Map<string, { code: string; status: string; amountMinor: number }>();
  transferCalls: { reference: string; amountMinor: number; recipientCode: string | null }[] = [];
  transferDown = false;
  /** The transfer goes through, but the answer never reaches us. */
  loseNextAnswer = false;
  lookupDown = false;
  /** Status a real transfer lands in. A webhook normally moves it on later. */
  transferStatus = "success";

  async resolveAccount() {
    this.guard(this.paymentsDown);
    return { accountName: "ADA OKAFOR" };
  }
  async createRecipient() {
    this.guard(this.paymentsDown);
    return `RCP_${randomUUID().slice(0, 8)}`;
  }
  async transfer(p: Parameters<PayoutProvider["transfer"]>[0]) {
    this.guard(this.transferDown);
    this.transferCalls.push({ reference: p.reference, amountMinor: p.amountMinor, recipientCode: p.recipientCode });
    const existing = this.transfers.get(p.reference);
    // a reference that already moved money doesn't move it again
    const entry =
      existing && existing.status !== "failed"
        ? existing
        : { code: `TRF_${randomUUID().slice(0, 8)}`, status: this.transferStatus, amountMinor: p.amountMinor };
    this.transfers.set(p.reference, entry);
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false;
      throw new ProviderError("Paystack unreachable: timed out");
    }
    return { transferCode: entry.code };
  }
  async lookup(reference: string) {
    this.guard(this.lookupDown);
    const t = this.transfers.get(reference);
    return t ? { transferCode: t.code, status: t.status } : null;
  }
  /** Money that really left: each reference once, failed ones not counted. */
  movedMinor() {
    return [...this.transfers.values()].filter((t) => t.status === "success").reduce((a, t) => a + t.amountMinor, 0);
  }
}

export class MemTexts implements TextSender {
  available = true;
  sent: { to: string; channel: string; text: string }[] = [];
  async send(m: { to: string; channel: "sms" | "whatsapp"; text: string; idempotencyKey: string }) {
    this.sent.push(m);
  }
  lastCode(to: string) {
    return /\b(\d{6})\b/.exec(this.sent.filter((m) => m.to === to).at(-1)?.text ?? "")?.[1] ?? "";
  }
}

export class FakeIdentity implements IdentityProvider {
  answer: "pending" | "verified" | "failed" = "verified";
  seen: Parameters<IdentityProvider["verify"]>[0][] = [];
  async verify(p: Parameters<IdentityProvider["verify"]>[0]) {
    this.seen.push(p);
    return { status: this.answer, customerCode: "CUS_test" };
  }
}

/** Records what would have gone to each phone. `gone` has left for good; `down` means the push service is failing. */
export class FakePush implements PushSender {
  available = true;
  publicKey: string | null = "BFakeVapidPublicKeyForTests";
  sent: { endpoint: string; message: PushMessage }[] = [];
  gone = new Set<string>();
  down = false;
  async send(to: PushAddress, message: PushMessage) {
    if (this.down) throw new ProviderError("push down");
    if (this.gone.has(to.endpoint)) return false;
    this.sent.push({ endpoint: to.endpoint, message });
    return true;
  }
}

/** Google, with the answer a test wants. */
export class FakeGoogle implements GoogleSignIn {
  available = true;
  profile: GoogleProfile = { sub: "google-1", email: "g@ajo.test", emailVerified: true, name: "Gabi Google" };
  asked: { code: string; verifier: string }[] = [];
  down = false;
  authorizeUrl(p: { state: string; challenge: string; redirectUri: string }) {
    return `https://google.test/auth?state=${p.state}&code_challenge=${p.challenge}&redirect_uri=${encodeURIComponent(p.redirectUri)}`;
  }
  async exchange(p: { code: string; verifier: string; redirectUri: string }) {
    if (this.down) throw new ProviderError("google down");
    this.asked.push({ code: p.code, verifier: p.verifier });
    return this.profile;
  }
}

/** Live rooms that only remember what they were told. */
export class MemLive implements LiveRooms {
  told: { circleId: string; event: LiveEvent; to: string[] }[] = [];
  async publish(circleId: string, event: LiveEvent, to: string[] = []) {
    this.told.push({ circleId, event, to });
  }
}
