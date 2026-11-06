import { createHash, randomUUID } from "node:crypto";
import { AppError, ProviderError } from "./errors.js";
import type {
  BreachedPasswords,
  EmailMessage,
  EmailSender,
  GoogleProfile,
  GoogleSignIn,
  IdentityProvider,
  PaymentProvider,
  PayoutProvider,
  PushAddress,
  PushMessage,
  PushSender,
  TextSender,
  VerifiedCharge,
} from "./ports.js";
import { encryptForPhone, fromB64u, vapidHeader } from "./webpush.js";

/** One adapter for Paystack's payments and transfers. Every call has a timeout; none is retried here. */
export class Paystack implements PaymentProvider, PayoutProvider {
  readonly needsRecipient = true;
  constructor(
    private readonly secret: string,
    private readonly base: string,
  ) {}

  private async call(method: string, path: string, body?: unknown) {
    let res: Response;
    try {
      res = await fetch(this.base + path, {
        method,
        signal: AbortSignal.timeout(10_000),
        headers: { authorization: `Bearer ${this.secret}`, ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch (e) {
      throw new ProviderError(`Paystack unreachable: ${(e as Error).message}`);
    }
    const json = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: any } | null;
    if (!res.ok || !json?.status) {
      throw new ProviderError(`Paystack ${path.split("?")[0]} ${res.status}: ${json?.message ?? "bad response"}`);
    }
    return json.data;
  }

  async initialize(p: Parameters<PaymentProvider["initialize"]>[0]) {
    const d = await this.call("POST", "/transaction/initialize", {
      email: p.email,
      amount: p.amountMinor,
      currency: "NGN",
      reference: p.reference,
      callback_url: p.callbackUrl,
      metadata: p.metadata,
      ...(p.channels?.length ? { channels: p.channels } : {}),
    });
    return { authorizationUrl: d.authorization_url as string };
  }

  async verify(reference: string): Promise<VerifiedCharge> {
    const d = await this.call("GET", `/transaction/verify/${encodeURIComponent(reference)}`);
    const a = d.authorization;
    return {
      status: d.status,
      amountMinor: d.amount,
      feesMinor: d.fees ?? 0,
      currency: d.currency,
      reference: d.reference,
      authorization: a?.authorization_code
        ? {
            code: a.authorization_code,
            reusable: a.reusable === true,
            label: `${String(a.brand ?? "card").toUpperCase()} •••• ${a.last4 ?? "????"}, expires ${a.exp_month ?? "??"}/${String(a.exp_year ?? "??").slice(-2)}`,
          }
        : null,
    };
  }

  async chargeAuthorization(p: Parameters<PaymentProvider["chargeAuthorization"]>[0]) {
    const d = await this.call("POST", "/transaction/charge_authorization", {
      email: p.email,
      amount: p.amountMinor,
      currency: "NGN",
      reference: p.reference,
      authorization_code: p.authorizationCode,
      metadata: p.metadata,
    });
    return { status: d.status as string };
  }

  async refund(reference: string) {
    await this.call("POST", "/refund", { transaction: reference });
  }

  async listSuccessful(fromIso: string, toIso: string) {
    const refs: string[] = [];
    for (let page = 1; page <= 20; page++) {
      const q = new URLSearchParams({
        status: "success",
        from: fromIso,
        to: toIso,
        perPage: "200",
        page: String(page),
      });
      const rows = (await this.call("GET", `/transaction?${q}`)) as { reference: string }[];
      refs.push(...rows.map((r) => r.reference));
      if (rows.length < 200) break;
    }
    return refs;
  }

  async initializeMandate(p: { email: string; callbackUrl: string }) {
    const d = await this.call("POST", "/customer/authorization/initialize", {
      email: p.email,
      channel: "direct_debit",
      callback_url: p.callbackUrl,
    });
    return { reference: d.reference as string, redirectUrl: d.redirect_url as string };
  }

  async verifyMandate(reference: string) {
    const d = await this.call("GET", `/customer/authorization/verify/${encodeURIComponent(reference)}`);
    return {
      active: d.active === true,
      code: (d.authorization_code as string | undefined) ?? null,
      label: `Direct debit, ${d.bank ?? "bank"} •••• ${d.last4 ?? "????"}`,
    };
  }

  /** Paystack checks the BVN against the bank account, and answers by webhook. */
  async verifyIdentity(p: Parameters<IdentityProvider["verify"]>[0]) {
    const customerCode =
      p.customerCode ??
      ((await this.call("POST", "/customer", { email: p.email, first_name: p.firstName, last_name: p.lastName }))
        .customer_code as string);
    await this.call("POST", `/customer/${customerCode}/identification`, {
      country: "NG",
      type: "bank_account",
      account_number: p.accountNumber,
      bvn: p.bvn,
      bank_code: p.bankCode,
      first_name: p.firstName,
      last_name: p.lastName,
    });
    return { status: "pending" as const, customerCode };
  }

  async resolveAccount(p: { accountNumber: string; bankCode: string }) {
    const q = new URLSearchParams({ account_number: p.accountNumber, bank_code: p.bankCode });
    const d = await this.call("GET", `/bank/resolve?${q}`);
    return { accountName: d.account_name as string };
  }

  async createRecipient(p: { name: string; accountNumber: string; bankCode: string }) {
    const d = await this.call("POST", "/transferrecipient", {
      type: "nuban",
      name: p.name,
      account_number: p.accountNumber,
      bank_code: p.bankCode,
      currency: "NGN",
    });
    return d.recipient_code as string;
  }

  async transfer(p: Parameters<PayoutProvider["transfer"]>[0]) {
    const d = await this.call("POST", "/transfer", {
      source: "balance",
      amount: p.amountMinor,
      recipient: p.recipientCode,
      reference: p.reference,
      reason: p.reason,
      currency: "NGN",
    });
    return { transferCode: d.transfer_code as string };
  }

  async lookup(reference: string) {
    try {
      const d = await this.call("GET", `/transfer/verify/${encodeURIComponent(reference)}`);
      return { transferCode: d.transfer_code as string, status: d.status as string };
    } catch (e) {
      if (e instanceof ProviderError && /\b(400|404)\b/.test(e.message)) return null;
      throw e;
    }
  }
}

/** The Lead Map's simulated payout provider: moves nothing, and says so. */
export class SimulatedPayouts implements PayoutProvider {
  readonly needsRecipient = false;
  private readonly transfers = new Map<string, string>();
  async resolveAccount() {
    return { accountName: "Simulated account" };
  }
  async createRecipient() {
    return `SIM_RCP_${randomUUID().slice(0, 8)}`;
  }
  async transfer(p: Parameters<PayoutProvider["transfer"]>[0]) {
    const code = this.transfers.get(p.reference) ?? `SIM_TRF_${randomUUID().slice(0, 8)}`;
    this.transfers.set(p.reference, code);
    return { transferCode: code };
  }
  async lookup(reference: string) {
    const code = this.transfers.get(reference);
    return code ? { transferCode: code, status: "success" } : null;
  }
}

export class ResendEmail implements EmailSender {
  constructor(
    private readonly key: string,
    private readonly from: string,
    private readonly base = "https://api.resend.com",
  ) {}
  async send(m: EmailMessage) {
    let res: Response;
    try {
      res = await fetch(`${this.base}/emails`, {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: {
          authorization: `Bearer ${this.key}`,
          "content-type": "application/json",
          "idempotency-key": m.idempotencyKey.slice(0, 256),
        },
        body: JSON.stringify({ from: this.from, to: m.to, subject: m.subject, text: m.text, html: m.html }),
      });
    } catch (e) {
      throw new ProviderError(`email provider unreachable: ${(e as Error).message}`);
    }
    if (!res.ok) throw new ProviderError(`email provider answered ${res.status}`);
  }
}

/** Hands each email to a callback. For a laptop only: config refuses it in production. */
export class LogEmail implements EmailSender {
  constructor(private readonly write: (m: EmailMessage) => void) {}
  async send(m: EmailMessage) {
    this.write(m);
  }
}

/** Have I Been Pwned's range API: only the first 5 characters of the hash leave this machine. */
export class PwnedPasswords implements BreachedPasswords {
  async isBreached(password: string) {
    const hash = createHash("sha1").update(password).digest("hex").toUpperCase();
    try {
      const res = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
        signal: AbortSignal.timeout(3000),
        headers: { "add-padding": "true" },
      });
      if (!res.ok) return false;
      return (await res.text()).split("\n").some((l) => l.startsWith(hash.slice(5)) && !l.trim().endsWith(":0"));
    } catch {
      return false; // the check must not stop anyone signing up when the service is down
    }
  }
}

export class NoBreachCheck implements BreachedPasswords {
  async isBreached() {
    return false;
  }
}

/** No SMS or WhatsApp account connected. The settings screen says so; nobody is told a text was sent. */
export class NoTexts implements TextSender {
  readonly available = false;
  async send() {
    throw new ProviderError("no text provider connected");
  }
}

/** Termii carries both SMS and WhatsApp in Nigeria, through one endpoint. */
export class TermiiTexts implements TextSender {
  readonly available = true;
  constructor(
    private readonly key: string,
    private readonly from: string,
    private readonly base = "https://api.ng.termii.com",
  ) {}
  async send(m: { to: string; channel: "sms" | "whatsapp"; text: string; idempotencyKey: string }) {
    let res: Response;
    try {
      res = await fetch(`${this.base}/api/sms/send`, {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          api_key: this.key,
          to: m.to.replace(/^\+/, ""),
          from: this.from,
          sms: m.text,
          type: "plain",
          channel: m.channel === "whatsapp" ? "whatsapp" : "dnd",
        }),
      });
    } catch (e) {
      throw new ProviderError(`text provider unreachable: ${(e as Error).message}`);
    }
    if (!res.ok) throw new ProviderError(`text provider answered ${res.status}`);
  }
}

/** For a laptop: hands each text to a callback. */
export class LogTexts implements TextSender {
  readonly available = true;
  constructor(private readonly write: (m: { to: string; channel: string; text: string }) => void) {}
  async send(m: { to: string; channel: "sms" | "whatsapp"; text: string; idempotencyKey: string }) {
    this.write(m);
  }
}

export class PaystackIdentity implements IdentityProvider {
  constructor(private readonly paystack: Paystack) {}
  verify(p: Parameters<IdentityProvider["verify"]>[0]) {
    return this.paystack.verifyIdentity(p);
  }
}

/** Simulated payouts have no real recipient to check. Says yes, and moves nothing. */
export class SimulatedIdentity implements IdentityProvider {
  async verify() {
    return { status: "verified" as const, customerCode: null };
  }
}

/** Phone notifications through each phone's own push service. See webpush.ts. */
export class WebPushSender implements PushSender {
  readonly available = true;
  constructor(
    readonly publicKey: string,
    private readonly privateKey: string,
    private readonly subject: string,
  ) {}
  async send(to: PushAddress, message: PushMessage) {
    const keys = { publicKey: fromB64u(this.publicKey), privateKey: fromB64u(this.privateKey) };
    const body = await encryptForPhone(
      new TextEncoder().encode(JSON.stringify(message)),
      fromB64u(to.p256dh),
      fromB64u(to.auth),
    );
    const res = await fetch(to.endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: {
        authorization: await vapidHeader(to.endpoint, keys, this.subject),
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        ttl: "86400",
        urgency: "normal",
      },
      body: body as BodyInit,
    });
    if (res.status === 404 || res.status === 410) return false;
    if (!res.ok) throw new ProviderError(`push service answered ${res.status}`);
    return true;
  }
}
export class NoPush implements PushSender {
  readonly available = false;
  readonly publicKey = null;
  async send() {
    return true;
  }
}

/** The authorisation-code flow with PKCE. The token comes straight from Google over TLS, so it needs no second check. */
export class GoogleOAuth implements GoogleSignIn {
  readonly available = true;
  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly authUrl: string,
    private readonly tokenUrl: string,
  ) {}
  authorizeUrl(p: { state: string; challenge: string; redirectUri: string }) {
    const q = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: p.redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state: p.state,
      code_challenge: p.challenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    return `${this.authUrl}?${q}`;
  }
  async exchange(p: { code: string; verifier: string; redirectUri: string }) {
    let res: Response;
    try {
      res = await fetch(this.tokenUrl, {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: p.code,
          code_verifier: p.verifier,
          redirect_uri: p.redirectUri,
          client_id: this.clientId,
          client_secret: this.clientSecret,
        }),
      });
    } catch (e) {
      throw new ProviderError(`google unreachable: ${(e as Error).message}`);
    }
    if (!res.ok) throw new ProviderError(`google answered ${res.status}`);
    const token = ((await res.json()) as { id_token?: string }).id_token;
    const part = token?.split(".")[1];
    if (!part) throw new ProviderError("google sent no identity");
    const claims = JSON.parse(new TextDecoder().decode(fromB64u(part))) as {
      sub: string;
      email: string;
      email_verified?: boolean | string;
      name?: string;
    };
    return {
      sub: claims.sub,
      email: claims.email.toLowerCase(),
      emailVerified: claims.email_verified === true || claims.email_verified === "true",
      name: claims.name?.trim().slice(0, 80) || claims.email.split("@")[0]!,
    };
  }
}
export class NoGoogle implements GoogleSignIn {
  readonly available = false;
  authorizeUrl(): string {
    throw new AppError("NOT_AVAILABLE");
  }
  async exchange(): Promise<GoogleProfile> {
    throw new AppError("NOT_AVAILABLE");
  }
}
