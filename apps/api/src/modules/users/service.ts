import { randomBytes } from "node:crypto";
import { type MeDto, type NotifyPrefsDto, type SessionDto, bankName } from "@ajo/shared";
import { audit } from "../../kernel/audit.js";
import { matchTotp, type Sealer, sha256Hex, toBase32 } from "../../kernel/crypto.js";
import { type Db, tx } from "../../kernel/db.js";
import { AppError, ProviderError } from "../../kernel/errors.js";
import type { SessionUser } from "../../kernel/http.js";
import { hashPassword } from "../../kernel/passwords.js";
import type { BreachedPasswords, PayoutProvider, TextSender } from "../../kernel/ports.js";
import type { SessionRepository } from "../auth/repository.js";
import type { Reauth } from "../auth/reauth.js";
import type { AuthService } from "../auth/service.js";
import type { NotificationService } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { UserRepository } from "./repository.js";

const noticeKey = (kind: string) => `${kind}:${randomBytes(8).toString("hex")}`;

export class UserService {
  constructor(
    private readonly db: Db,
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly auth: AuthService,
    private readonly notifications: NotificationService,
    private readonly payouts: PayoutProvider,
    private readonly breached: BreachedPasswords,
    private readonly sealer: Sealer,
    private readonly texts: TextSender,
    private readonly featuresOff: string[],
    private readonly reauth: Reauth,
  ) {}

  me(u: SessionUser, sessionToken: string): MeDto {
    return {
      user: {
        id: u.id,
        name: u.name,
        email: u.email,
        language: u.language,
        isAdmin: this.auth.isAdmin(u.email),
        twoStep: !!u.totp_enabled_at,
        hasPassword: u.has_password,
        notify: u.notify as unknown as NotifyPrefsDto,
        payoutAccount: u.account_last4
          ? {
              bankCode: u.bank_code!,
              bankName: bankName(u.bank_code),
              last4: u.account_last4,
              accountName: u.account_name,
            }
          : null,
        card: u.card_label,
        hasPhoto: u.has_photo,
        phone: u.phone,
        textChannel: u.text_channel,
        textsAvailable: this.texts.available,
        identity: u.identity_status,
        featuresOff: this.featuresOff,
      },
      csrfToken: this.auth.csrfFor(sessionToken),
    };
  }

  updateProfile(id: string, p: { name?: string; language?: string }) {
    return this.users.updateProfile(this.db, id, p);
  }
  setNotify(id: string, prefs: NotifyPrefsDto) {
    return this.users.setNotify(this.db, id, prefs);
  }

  /** For an account with no password: the code that stands in for one. */
  sendConfirmCode(u: SessionUser) {
    return this.reauth.sendCode(u);
  }

  async changePassword(u: SessionUser, keep: Buffer, current: string, next: string) {
    await this.reauth.check(u.id, current);
    if (await this.breached.isBreached(next)) {
      throw new AppError("BREACHED_PASSWORD", undefined, [
        { path: "next", message: "This password has appeared in a data breach. Choose another." },
      ]);
    }
    const hash = await hashPassword(next);
    await tx(this.db, async (q) => {
      await this.users.setPassword(q, u.id, hash);
      await this.sessions.revokeOthers(q, u.id, keep);
      await audit(q, "password.changed", u.id, null, u.id);
      await this.notifications.enqueue(q, "security", noticeKey("password-changed"), u.email, mail.passwordChanged());
    });
  }

  async listSessions(userId: string, current: Buffer): Promise<SessionDto[]> {
    const rows = await this.sessions.list(this.db, userId);
    return rows.map((s) => ({
      id: s.id,
      device: s.user_agent,
      lastSeenAt: new Date(s.last_seen_at).toISOString(),
      current: s.token_hash.equals(current),
    }));
  }
  revokeOtherSessions(userId: string, keep: Buffer) {
    return this.sessions.revokeOthers(this.db, userId, keep);
  }
  revokeSession(userId: string, id: string, keep: Buffer) {
    return this.sessions.revokeById(this.db, userId, id, keep);
  }

  async beginTwoStep(u: SessionUser) {
    if (u.totp_enabled_at) throw new AppError("ALREADY_ON");
    const secret = toBase32(randomBytes(20));
    await this.users.setPendingTotp(this.db, u.id, this.sealer.seal(secret));
    return {
      secret,
      otpauthUrl: `otpauth://totp/${encodeURIComponent(`Ajo:${u.email}`)}?secret=${secret}&issuer=Ajo&digits=6&period=30`,
    };
  }

  /** Proves the app works before turning it on. The recovery codes are shown once and stored hashed. */
  async enableTwoStep(u: SessionUser, code: string) {
    const enc = await this.users.totpEnc(this.db, u.id);
    if (!enc || matchTotp(this.sealer.unseal(enc), code) === null) throw new AppError("BAD_CODE");
    const codes = Array.from({ length: 8 }, () =>
      randomBytes(5)
        .toString("hex")
        .toUpperCase()
        .replace(/(.{5})/, "$1-"),
    );
    await tx(this.db, async (q) => {
      await this.users.enableTotp(q, u.id, codes.map(sha256Hex));
      await audit(q, "2fa.enabled", u.id, null, u.id);
      await this.notifications.enqueue(q, "security", noticeKey("2fa-on"), u.email, mail.twoStep(true));
    });
    return codes;
  }

  async disableTwoStep(u: SessionUser, password: string) {
    await this.reauth.check(u.id, password);
    await tx(this.db, async (q) => {
      await this.users.disableTotp(q, u.id);
      await audit(q, "2fa.disabled", u.id, null, u.id);
      await this.notifications.enqueue(q, "security", noticeKey("2fa-off"), u.email, mail.twoStep(false));
    });
  }

  /** The member confirms the name the bank returns before saving. */
  async resolveAccount(bankCode: string, accountNumber: string) {
    try {
      return await this.payouts.resolveAccount({ bankCode, accountNumber });
    } catch (e) {
      if (e instanceof ProviderError && /\b(400|404|422)\b/.test(e.message)) throw new AppError("BAD_ACCOUNT");
      throw e;
    }
  }

  async savePayoutAccount(u: SessionUser, bankCode: string, accountNumber: string) {
    const { accountName } = await this.resolveAccount(bankCode, accountNumber);
    const recipientCode = await this.payouts.createRecipient({ name: accountName, accountNumber, bankCode });
    // a new account has to be checked again before a pot can go to it
    await tx(this.db, async (q) => {
      await this.users.resetIdentity(q, u.id);
      await this.users.setPayoutAccount(q, u.id, {
        bankCode,
        accountEnc: this.sealer.seal(accountNumber),
        last4: accountNumber.slice(-4),
        accountName,
        recipientCode,
      });
      await audit(q, "payout_account.changed", u.id, { last4: accountNumber.slice(-4) }, u.id);
    });
    return { accountName };
  }

  removeCard(id: string) {
    return tx(this.db, async (q) => {
      await this.users.clearCard(q, id);
      await this.users.turnOffAutopay(q, id);
      await audit(q, "card.removed", id, null, id);
    });
  }
}
