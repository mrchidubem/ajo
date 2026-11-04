import { randomInt, randomUUID } from "node:crypto";
import type { Config } from "../../config.js";
import { audit } from "../../kernel/audit.js";
import { hmacBase64, matchTotp, randomToken, type Sealer, sameText, sha256, sha256Hex } from "../../kernel/crypto.js";
import { type Db, tx } from "../../kernel/db.js";
import { AppError } from "../../kernel/errors.js";
import { burnVerify, hashPassword, verifyPassword } from "../../kernel/passwords.js";
import type { BreachedPasswords, KeyValue } from "../../kernel/ports.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import type { NotificationService } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { UserRepository } from "../users/repository.js";
import type { PasswordResetRepository, SessionRepository } from "./repository.js";

const TICKET_SECONDS = 600;
const MAX_CODE_TRIES = 5;
const SIGNIN_FAIL_MAX = 5;
const SIGNIN_FAIL_WINDOW = 900;

type SignupTicket = { email: string; name: string; codeHmac: string; tries: number };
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
  ) {}

  private codeHmac(ticketId: string, code: string) {
    return hmacBase64(this.cfg.CSRF_SECRET, `signup:${ticketId}:${code}`);
  }

  private async refuseBreached(password: string, path = "password") {
    if (await this.breached.isBreached(password)) {
      throw new AppError("BREACHED_PASSWORD", undefined, [
        { path, message: "This password has appeared in a data breach. Choose another." },
      ]);
    }
  }

  /** Opens a ticket; no user row yet. A registered email gets the same answer, and a decoy ticket. */
  async signUp(email: string, name: string) {
    await this.rate.check(`signup:email:${sha256Hex(email)}`, 5, 3600);
    const ticketId = randomUUID();
    const code = String(randomInt(100_000, 1_000_000));
    const exists = await this.users.existsByEmail(this.db, email);
    const ticket: SignupTicket = {
      email,
      name,
      codeHmac: exists ? this.codeHmac(ticketId, randomToken()) : this.codeHmac(ticketId, code),
      tries: 0,
    };
    await this.kv.set(`signup:${ticketId}`, JSON.stringify(ticket), TICKET_SECONDS);
    // sent from the request: a queued job would keep the plain code in Redis
    if (exists) {
      await this.notifications.sendNow(email, mail.accountExists(`${this.cfg.APP_URL}/signin`), `exists-${ticketId}`);
    } else {
      await this.notifications.sendNow(email, mail.signupCode(code), `signup-${ticketId}`);
    }
    return ticketId;
  }

  /** Verify and complete in one call: count the try, compare in constant time, then create the account. */
  async verify(ticketId: string, code: string, password: string, userAgent: string | null) {
    const key = `signup:${ticketId}`;
    const raw = await this.kv.get(key);
    if (!raw) throw new AppError("BAD_CODE");
    const ticket = JSON.parse(raw) as SignupTicket;
    if (!sameText(ticket.codeHmac, this.codeHmac(ticketId, code))) {
      ticket.tries += 1;
      if (ticket.tries >= MAX_CODE_TRIES) await this.kv.del(key);
      else await this.kv.set(key, JSON.stringify(ticket), TICKET_SECONDS);
      throw new AppError("BAD_CODE");
    }
    await this.refuseBreached(password);
    const hash = await hashPassword(password);
    const token = await tx(this.db, async (q) => {
      const id = await this.users.insert(q, { email: ticket.email, name: ticket.name, passwordHash: hash });
      if (!id) throw new AppError("BAD_CODE");
      await audit(q, "user.signed_up", id, null, id);
      return this.openSession(q, id, userAgent);
    });
    await this.kv.del(key);
    return token;
  }

  /** Two-step accounts get a ticket instead of a session. One message for every failure. */
  async signIn(email: string, password: string, userAgent: string | null) {
    const failKey = `signin:fail:${sha256Hex(email)}`;
    await this.rate.refuseIfOver(failKey, SIGNIN_FAIL_MAX, SIGNIN_FAIL_WINDOW);
    const u = await this.users.credentialsByEmail(this.db, email);
    let ok = false;
    if (u) ok = await verifyPassword(u.password_hash, password);
    else await burnVerify(password);
    if (!u || !ok) {
      await this.rate.recordFailure(failKey, SIGNIN_FAIL_WINDOW);
      throw new AppError("BAD_CREDENTIALS");
    }
    await this.rate.clear(failKey);
    if (u.totp_enabled_at) {
      const ticketId = randomUUID();
      const ticket: TwoStepTicket = { userId: u.id, tries: 0 };
      await this.kv.set(`2fa:${ticketId}`, JSON.stringify(ticket), 300);
      return { twoStep: true as const, ticketId };
    }
    const token = await tx(this.db, async (q) => {
      await audit(q, "session.signed_in", u.id, null, u.id);
      return this.openSession(q, u.id, userAgent);
    });
    return { twoStep: false as const, token };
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
