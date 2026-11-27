import { audit } from "../../kernel/audit.js";
import { randomToken, sha256 } from "../../kernel/crypto.js";
import { type Db, type Q, tx } from "../../kernel/db.js";
import { AppError } from "../../kernel/errors.js";
import type { SessionUser } from "../../kernel/http.js";
import { hashPassword, verifyPassword } from "../../kernel/passwords.js";
import type { Reauth } from "./reauth.js";
import type { SessionRepository } from "./repository.js";

/** How long a device stays trusted before a full sign-in is needed again. */
export const DEVICE_DAYS = 90;
/** Wrong PINs in a row before the device stops being trusted. */
export const PIN_TRIES = 5;

/** A PIN anyone would try first: one digit six times, a straight run, or a short pattern repeated. */
export function weakPin(pin: string) {
  if (/^(\d)\1{5}$/.test(pin)) return true;
  const steps = [...pin].map((d, i) => (i ? Number(d) - Number(pin[i - 1]) : 0)).slice(1);
  if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) return true;
  if (/^(\d\d)\1\1$/.test(pin) || /^(\d{3})\1$/.test(pin)) return true;
  return ["112233", "102030", "696969", "007007"].includes(pin);
}

type DeviceRow = {
  id: string;
  user_id: string;
  pin_hash: string;
  failed_tries: number;
  credential_id: Buffer | null;
  name: string;
};

export class TrustedDeviceRepository {
  create(q: Q, userId: string, tokenHash: Buffer, pinHash: string, userAgent: string | null, sessionHash: Buffer) {
    return q.query(
      `insert into trusted_devices(user_id,token_hash,pin_hash,user_agent,session_hash,expires_at)
       values ($1,$2,$3,$4,$5,now()+make_interval(days=>$6))`,
      [userId, tokenHash, pinHash, userAgent?.slice(0, 300) ?? null, sessionHash, DEVICE_DAYS],
    );
  }
  /** A live device: not removed, not expired, and its person still has an account. */
  async live(q: Q, tokenHash: Buffer): Promise<DeviceRow | undefined> {
    const r = await q.query(
      `select d.id,d.user_id,d.pin_hash,d.failed_tries,d.credential_id,u.name
       from trusted_devices d join users u on u.id=d.user_id
       where d.token_hash=$1 and d.revoked_at is null and d.expires_at>now()`,
      [tokenHash],
    );
    return r.rows[0];
  }
  async wrongPin(q: Q, id: string): Promise<number> {
    const r = await q.query(
      `update trusted_devices set failed_tries=failed_tries+1,
         revoked_at=case when failed_tries+1>=$2 then now() else revoked_at end
       where id=$1 returning failed_tries`,
      [id, PIN_TRIES],
    );
    return r.rows[0]?.failed_tries ?? PIN_TRIES;
  }
  unlocked(q: Q, id: string, sessionHash: Buffer) {
    return q.query("update trusted_devices set failed_tries=0,last_used_at=now(),session_hash=$2 where id=$1", [
      id,
      sessionHash,
    ]);
  }
  revokeByToken(q: Q, tokenHash: Buffer) {
    return q.query("update trusted_devices set revoked_at=now() where token_hash=$1 and revoked_at is null", [
      tokenHash,
    ]);
  }
  /** One trusted device per browser: trusting it again replaces the old record. */
  revokeForSession(q: Q, userId: string, sessionHash: Buffer) {
    return q.query(
      "update trusted_devices set revoked_at=now() where user_id=$1 and session_hash=$2 and revoked_at is null",
      [userId, sessionHash],
    );
  }
  async onForSession(q: Q, sessionHash: Buffer) {
    const r = await q.query(
      "select 1 from trusted_devices where session_hash=$1 and revoked_at is null and expires_at>now() limit 1",
      [sessionHash],
    );
    return (r.rowCount ?? 0) > 0;
  }
}

/**
 * Quick unlock: on a device you chose to trust, a 6-digit PIN opens a new session when the old one has ended.
 * The device holds a random key in an HttpOnly cookie (only its hash is stored); the PIN is stored as argon2.
 * Five wrong PINs and the device is no longer trusted. Every way sessions end for everyone (password reset,
 * "sign out everywhere else", a new email, deleting the account) ends device trust too: see SessionRepository.
 */
export class QuickUnlockService {
  constructor(
    private readonly db: Db,
    private readonly devices: TrustedDeviceRepository,
    private readonly sessions: SessionRepository,
    private readonly reauth: Reauth,
  ) {}

  /** Trust this device. Needs your password (or an emailed code) as well as a live session. */
  async trust(u: SessionUser, sessionHash: Buffer, pin: string, secret: string, userAgent: string | null) {
    if (weakPin(pin))
      throw new AppError("WEAK_PIN", undefined, [{ path: "pin", message: "Choose a PIN that is harder to guess" }]);
    await this.reauth.check(u.id, secret);
    const token = randomToken(32);
    const pinHash = await hashPassword(pin);
    await tx(this.db, async (q) => {
      await this.devices.revokeForSession(q, u.id, sessionHash);
      await this.devices.create(q, u.id, sha256(token), pinHash, userAgent, sessionHash);
      await audit(q, "device.trusted", u.id, null, u.id);
    });
    return token;
  }

  isOn(sessionHash: Buffer) {
    return this.devices.onForSession(this.db, sessionHash);
  }

  async status(token: string | undefined) {
    if (!token) return { trusted: false as const };
    const d = await this.devices.live(this.db, sha256(token));
    if (!d) return { trusted: false as const };
    return { trusted: true as const, name: d.name.split(/\s+/)[0] ?? d.name, fingerprint: !!d.credential_id };
  }

  /** The right PIN opens a new session on this device; a wrong one counts towards the limit. */
  async unlock(token: string | undefined, pin: string, userAgent: string | null) {
    if (!token) throw new AppError("NOT_TRUSTED");
    const tokenHash = sha256(token);
    const d = await this.devices.live(this.db, tokenHash);
    if (!d) throw new AppError("NOT_TRUSTED");
    if (!(await verifyPassword(d.pin_hash, pin))) {
      const tries = await tx(this.db, async (q) => {
        const n = await this.devices.wrongPin(q, d.id);
        if (n >= PIN_TRIES) await audit(q, "device.locked_out", d.user_id, null, null);
        return n;
      });
      if (tries >= PIN_TRIES) throw new AppError("DEVICE_LOCKED");
      throw new AppError("WRONG_PIN", undefined, [{ path: "pin", message: `${PIN_TRIES - tries}` }]);
    }
    return tx(this.db, async (q) => {
      const session = randomToken(32);
      await this.sessions.create(q, sha256(session), d.user_id, userAgent);
      await this.devices.unlocked(q, d.id, sha256(session));
      await audit(q, "device.unlocked", d.user_id, null, d.user_id);
      return session;
    });
  }

  /** Stop trusting this device: from Settings, or "use another account" on the unlock screen. */
  async forget(token: string | undefined, userId: string | null) {
    if (!token) return;
    await tx(this.db, async (q) => {
      const r = await this.devices.revokeByToken(q, sha256(token));
      if ((r.rowCount ?? 0) > 0 && userId) await audit(q, "device.removed", userId, null, userId);
    });
  }
}
