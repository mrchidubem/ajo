import { randomInt } from "node:crypto";
import type { Config } from "../../config.js";
import { hmacBase64, sameText } from "../../kernel/crypto.js";
import type { Db } from "../../kernel/db.js";
import { AppError } from "../../kernel/errors.js";
import type { SessionUser } from "../../kernel/http.js";
import { verifyPassword } from "../../kernel/passwords.js";
import type { KeyValue } from "../../kernel/ports.js";
import type { RateLimiter } from "../../kernel/rate-limit.js";
import type { NotificationService } from "../notifications/service.js";
import { mail } from "../notifications/templates.js";
import type { UserRepository } from "../users/repository.js";

const CODE_SECONDS = 600;
const MAX_TRIES = 5;
type Stored = { hmac: string; tries: number };

/**
 * Proving it's still you, before something that can't be undone: your password if you chose one, or a code we
 * email you if you never did. A stolen session alone can't do these things either way.
 */
export class Reauth {
  constructor(
    private readonly db: Db,
    private readonly users: UserRepository,
    private readonly kv: KeyValue,
    private readonly rate: RateLimiter,
    private readonly notifications: NotificationService,
    private readonly cfg: Config,
  ) {}

  private mac(userId: string, code: string) {
    return hmacBase64(this.cfg.CSRF_SECRET, `reauth:${userId}:${code}`);
  }

  async sendCode(u: SessionUser) {
    await this.rate.check(`reauth:${u.id}`, 5, 3600);
    const code = String(randomInt(100_000, 1_000_000));
    const stored: Stored = { hmac: this.mac(u.id, code), tries: 0 };
    await this.kv.set(`reauth:${u.id}`, JSON.stringify(stored), CODE_SECONDS);
    await this.notifications.sendNow(u.email, mail.confirmCode(code), `reauth-${u.id}-${Date.now()}`);
  }

  /** `secret` is the password, or for an account with none, the emailed code. A code works once. */
  async check(userId: string, secret: string) {
    const hash = await this.users.passwordHash(this.db, userId);
    if (hash) {
      if (!(await verifyPassword(hash, secret))) throw new AppError("WRONG_PASSWORD");
      return;
    }
    const key = `reauth:${userId}`;
    const raw = await this.kv.get(key);
    if (!raw) throw new AppError("BAD_CODE");
    const stored = JSON.parse(raw) as Stored;
    if (sameText(stored.hmac, this.mac(userId, secret.trim()))) {
      await this.kv.del(key);
      return;
    }
    stored.tries += 1;
    if (stored.tries >= MAX_TRIES) await this.kv.del(key);
    else await this.kv.set(key, JSON.stringify(stored), CODE_SECONDS);
    throw new AppError("BAD_CODE");
  }
}
