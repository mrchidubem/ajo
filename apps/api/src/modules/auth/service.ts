import { randomInt, randomUUID } from "node:crypto";
import type { Config } from "../../config.js";
import { audit } from "../../kernel/audit.js";
import { hmacBase64, matchTotp, randomToken, type Sealer, sameText, sha256, sha256Hex } from "../../kernel/crypto.js";
import { type Db, tx } from "../../kernel/db.js";
import { AppError } from "../../kernel/errors.js";
import { burnVerify, hashPassword, verifyPassword } from "../../kernel/passwords.js";
import type { BreachedPasswords, GoogleSignIn, KeyValue } from "../../kernel/ports.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import type { NotificationService } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { UserRepository } from "../users/repository.js";
import type { PasswordResetRepository, SessionRepository } from "./repository.js";

const TICKET_SECONDS = 600;
const MAX_CODE_TRIES = 5;
const SIGNIN_FAIL_MAX = 5;
const SIGNIN_FAIL_WINDOW = 900;

type CodeTicket = { email: string; name?: string; codeHmac: string; tries: number };
type GoogleTicket = { verifier: string; next: string };
type TwoStepTicket = { userId: string; tries: number };

export class AuthService {
  constructor(
    private readonly db: Db,
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly resets: PasswordResetRepository,
    private readonly kv: KeyValue,
    private readonly rate: RateLimiter,
    private readonly notifications: NotificationService,
    private readonly breached: BreachedPasswords,
    private readonly sealer: Sealer,
    private readonly cfg: Config,
    private readonly google: GoogleSignIn,
  ) {}

  private async refuseBreached(password: string, path = "password") {
    if (await this.breached.isBreached(password)) {
      throw new AppError("BREACHED_PASSWORD", undefined, [
        { path, message: "This password has appeared in a data breach. Choose another." },
      ]);
    }
  }

  private mac(ticketId: string, code: string) {
    return hmacBase64(this.cfg.CSRF_SECRET, `code:${ticketId}:${code}`);
  }

  /**
   * Sends a code to the address. It works whether or not the address has an account yet, so the answer here and the
   * email are the same either way: nobody can use this to find out who is on Ajo.
   */
  async startCode(email: string, name?: string) {
    await this.rate.check(`code:email:${sha256Hex(email)}`, 5, 3600);
    const ticketId = randomUUID();
    const code = String(randomInt(100_000, 1_000_000));
    const ticket: CodeTicket = { email, name, codeHmac: this.mac(ticketId, code), tries: 0 };
    await this.kv.set(`code:${ticketId}`, JSON.stringify(ticket), TICKET_SECONDS);
    // sent from the request: a queued job would keep the plain code in the queue's store
    await this.notifications.sendNow(email, mail.code(code), `code-${ticketId}`);
    return ticketId;
  }

  /**
   * The code proves the address is yours. An account opens, or a new one starts, and a new one with no name yet is
   * asked for it: the ticket stays open for that one more call.
   */
  async verifyCode(
    ticketId: string,
    code: string,
    extra: { name?: string; language?: string },
    userAgent: string | null,
  ) {
    const key = `code:${ticketId}`;
    const raw = await this.kv.get(key);
    if (!raw) throw new AppError("BAD_CODE");
    const ticket = JSON.parse(raw) as CodeTicket;
    if (!sameText(ticket.codeHmac, this.mac(ticketId, code))) {
      ticket.tries += 1;
      if (ticket.tries >= MAX_CODE_TRIES) await this.kv.del(key);
      else await this.kv.set(key, JSON.stringify(ticket), TICKET_SECONDS);
      throw new AppError("BAD_CODE");
    }
    const found = await this.users.credentialsByEmail(this.db, ticket.email);
    if (found) {
      await this.kv.del(key);
      return this.finishSignIn(found, userAgent, "code");
    }
    const name = extra.name ?? ticket.name;
    if (!name) return { needName: true as const };
    const token = await tx(this.db, async (q) => {
      const id = await this.users.insert(q, { email: ticket.email, name, language: extra.language });
      if (!id) throw new AppError("BAD_CODE");
      await audit(q, "user.signed_up", id, null, id);
      return this.openSession(q, id, userAgent);
    });
    await this.kv.del(key);
    return { twoStep: false as const, token, created: true };
  }

  /** Whichever way someone proved who they are, a two-step account still takes its second step. */
  private async finishSignIn(
    u: { id: string; totp_enabled_at: string | null },
    userAgent: string | null,
    how: "password" | "code" | "google",
  ) {
    if (u.totp_enabled_at) {
      const ticketId = randomUUID();
      const ticket: TwoStepTicket = { userId: u.id, tries: 0 };
      await this.kv.set(`2fa:${ticketId}`, JSON.stringify(ticket), 300);
      return { twoStep: true as const, ticketId };
    }
    const token = await tx(this.db, async (q) => {
      await audit(q, "session.signed_in", u.id, { how }, u.id);
      return this.openSession(q, u.id, userAgent);
    });
    return { twoStep: false as const, token, created: false };
  }

  // ---- Google ----

  get googleAvailable() {
    return this.google.available;
  }
  private googleRedirect() {
    return `${this.cfg.APP_URL}/api/v1/auth/google/callback`;
  }

  /** Where to send the browser, and the state its cookie must bring back, so nobody else can finish this sign-in. */
  async googleStart(next: string) {
    const state = randomToken(24);
    const verifier = randomToken(32);
    const ticket: GoogleTicket = { verifier, next };
    await this.kv.set(`google:${state}`, JSON.stringify(ticket), 600);
    const challenge = sha256(verifier).toString("base64url");
    return { state, url: this.google.authorizeUrl({ state, challenge, redirectUri: this.googleRedirect() }) };
  }

  /** A verified Google address joins the account with that address, or starts one. An unverified address does neither. */
  async googleFinish(state: string, cookieState: string | undefined, code: string, userAgent: string | null) {
    if (!state || !cookieState || !sameText(state, cookieState)) throw new AppError("BAD_TOKEN");
    const key = `google:${state}`;
    const raw = await this.kv.get(key);
    if (!raw) throw new AppError("BAD_TOKEN");
    await this.kv.del(key);
    const ticket = JSON.parse(raw) as GoogleTicket;
    const profile = await this.google.exchange({
      code,
      verifier: ticket.verifier,
      redirectUri: this.googleRedirect(),
    });
    const linked = await this.users.byGoogle(this.db, profile.sub);
    if (linked) return { next: ticket.next, ...(await this.finishSignIn(linked, userAgent, "google")) };
    if (!profile.emailVerified) throw new AppError("BAD_TOKEN");
    const existing = await this.users.credentialsByEmail(this.db, profile.email);
    if (existing) {
      await this.users.linkGoogle(this.db, existing.id, profile.sub);
      return { next: ticket.next, ...(await this.finishSignIn(existing, userAgent, "google")) };
    }
    const token = await tx(this.db, async (q) => {
      const id = await this.users.insert(q, { email: profile.email, name: profile.name, googleSub: profile.sub });
      if (!id) throw new AppError("BAD_TOKEN");
      await audit(q, "user.signed_up", id, { how: "google" }, id);
      return this.openSession(q, id, userAgent);
    });
    return { next: ticket.next, twoStep: false as const, token, created: true };
  }

  /** Two-step accounts get a ticket instead of a session. One message for every failure. */
  async signIn(email: string, password: string, userAgent: string | null) {
    const failKey = `signin:fail:${sha256Hex(email)}`;
    await this.rate.refuseIfOver(failKey, SIGNIN_FAIL_MAX, SIGNIN_FAIL_WINDOW);
    const u = await this.users.credentialsByEmail(this.db, email);
    let ok = false;
    if (u?.password_hash) ok = await verifyPassword(u.password_hash, password);
    else await burnVerify(password);
    if (!u || !ok) {
      await this.rate.recordFailure(failKey, SIGNIN_FAIL_WINDOW);
      throw new AppError("BAD_CREDENTIALS");
    }
    await this.rate.clear(failKey);
    return this.finishSignIn(u, userAgent, "password");
  }

  /** The second half of a two-step sign-in. An authenticator code works once; a recovery code is spent. */
  async completeTwoStep(ticketId: string, code: string, userAgent: string | null) {
    const key = `2fa:${ticketId}`;
    const raw = await this.kv.get(key);
    if (!raw) throw new AppError("BAD_CODE");
    const ticket = JSON.parse(raw) as TwoStepTicket;
    let ok = false;
    if (/^\d{6}$/.test(code)) {
      const enc = await this.users.totpEnc(this.db, ticket.userId);
      const step = enc ? matchTotp(this.sealer.unseal(enc), code) : null;
      if (step !== null) {
        const used = `totp-used:${ticket.userId}:${step}`;
        if (!(await this.kv.get(used))) {
          await this.kv.set(used, "1", 120);
          ok = true;
        }
      }
    } else {
      ok = await this.users.consumeRecovery(this.db, ticket.userId, sha256Hex(code.toUpperCase()));
    }
    if (!ok) {
      ticket.tries += 1;
      if (ticket.tries >= MAX_CODE_TRIES) await this.kv.del(key);
      else await this.kv.set(key, JSON.stringify(ticket), 300);
      throw new AppError("BAD_CODE");
    }
    await this.kv.del(key);
    return tx(this.db, async (q) => {
      await audit(q, "session.signed_in", ticket.userId, { twoStep: true }, ticket.userId);
      return this.openSession(q, ticket.userId, userAgent);
    });
  }

  signOut(tokenHash: Buffer) {
    return this.sessions.revoke(this.db, tokenHash);
  }

  /** The same answer either way: this must not reveal who has an account. */
  async forgot(email: string) {
    await this.rate.check(`forgot:email:${sha256Hex(email)}`, 3, 3600);
    const id = await this.users.idByEmail(this.db, email);
    if (!id) return;
    const token = randomToken();
    await this.resets.create(this.db, sha256(token), id);
    await this.notifications.sendNow(
      email,
      mail.reset(`${this.cfg.APP_URL}/reset?token=${token}`),
      `reset-${sha256Hex(token).slice(0, 24)}`,
    );
  }

  /** A hashed single-use token, then the new hash, then every session revoked. */
  async reset(token: string, password: string) {
    await this.refuseBreached(password);
    const hash = await hashPassword(password);
    await tx(this.db, async (q) => {
      const id = await this.resets.consume(q, sha256(token));
      if (!id) throw new AppError("BAD_TOKEN");
      await this.users.setPassword(q, id, hash);
      await this.sessions.revokeAll(q, id);
      await audit(q, "password.reset", id, null, id);
      await this.notifications.enqueue(
        q,
        "security",
        `password-changed:${sha256Hex(token).slice(0, 24)}`,
        await this.users.emailOf(q, id),
        mail.passwordChanged(),
      );
    });
  }

  /** 32 random bytes go to the cookie; only their SHA-256 goes into the table. */
  private async openSession(q: Parameters<SessionRepository["create"]>[0], userId: string, userAgent: string | null) {
    const token = randomToken(32);
    await this.sessions.create(q, sha256(token), userId, userAgent);
    return token;
  }

  async userForToken(token: string) {
    const tokenHash = sha256(token);
    const user = await this.sessions.touch(this.db, tokenHash);
    return user ? { user, tokenHash } : null;
  }

  csrfFor(token: string) {
    return hmacBase64(this.cfg.CSRF_SECRET, token);
  }
  isAdmin(email: string) {
    return this.cfg.ADMIN_EMAILS.split(",")
      .map((x) => x.trim().toLowerCase())
      .includes(email);
  }
}
