import type { Db, Q } from "../../kernel/db.js";
import type { SessionUser } from "../../kernel/http.js";
import { SESSION_USER_COLUMNS } from "../users/repository.js";

export const SESSION_ABSOLUTE_HOURS = 12;
export const SESSION_IDLE_MINUTES = 15;

export class SessionRepository {
  create(q: Q, tokenHash: Buffer, userId: string, userAgent: string | null) {
    return q.query(
      "insert into sessions(token_hash,user_id,user_agent,expires_at) values ($1,$2,$3,now()+make_interval(hours=>$4))",
      [tokenHash, userId, userAgent?.slice(0, 300) ?? null, SESSION_ABSOLUTE_HOURS],
    );
  }

  /** Finds a live session and marks it seen, in one statement. Revoked, expired or idle: no row. */
  async touch(q: Q, tokenHash: Buffer): Promise<SessionUser | undefined> {
    const r = await q.query(
      `with s as (
         update sessions set last_seen_at=now()
         where token_hash=$1 and revoked_at is null and expires_at>now()
           and last_seen_at>now()-make_interval(mins=>$2)
         returning user_id)
       select ${SESSION_USER_COLUMNS} from users u join s on s.user_id=u.id`,
      [tokenHash, SESSION_IDLE_MINUTES],
    );
    return r.rows[0];
  }

  revoke(q: Q, tokenHash: Buffer) {
    return q.query("update sessions set revoked_at=now() where token_hash=$1", [tokenHash]);
  }
  // Ending sessions ends quick unlock with them: a device can't open a new session after its person said
  // "sign out everywhere", reset a password, changed email or left. The device behind the kept session stays.
  async revokeOthers(q: Q, userId: string, keep: Buffer) {
    await q.query(
      "update trusted_devices set revoked_at=now() where user_id=$1 and revoked_at is null and session_hash is distinct from $2",
      [userId, keep],
    );
    return q.query("update sessions set revoked_at=now() where user_id=$1 and token_hash<>$2 and revoked_at is null", [
      userId,
      keep,
    ]);
  }
  async revokeAll(q: Q, userId: string) {
    await q.query("update trusted_devices set revoked_at=now() where user_id=$1 and revoked_at is null", [userId]);
    return q.query("update sessions set revoked_at=now() where user_id=$1 and revoked_at is null", [userId]);
  }
  /** Sessions are shown by a short id: the start of the hash, which reveals nothing. */
  async revokeById(q: Q, userId: string, id: string, keep: Buffer) {
    await q.query(
      `update trusted_devices set revoked_at=now() where user_id=$1 and revoked_at is null
         and left(encode(session_hash,'hex'),16)=$2 and session_hash<>$3`,
      [userId, id, keep],
    );
    return q.query(
      "update sessions set revoked_at=now() where user_id=$1 and left(encode(token_hash,'hex'),16)=$2 and token_hash<>$3",
      [userId, id, keep],
    );
  }
  async list(q: Q, userId: string) {
    const r = await q.query(
      `select left(encode(token_hash,'hex'),16) as id,token_hash,user_agent,last_seen_at from sessions
       where user_id=$1 and revoked_at is null and expires_at>now()
         and last_seen_at>now()-make_interval(mins=>$2) order by last_seen_at desc`,
      [userId, SESSION_IDLE_MINUTES],
    );
    return r.rows as { id: string; token_hash: Buffer; user_agent: string | null; last_seen_at: string }[];
  }
}

export class PasswordResetRepository {
  create(db: Db, tokenHash: Buffer, userId: string) {
    return db.query(
      "insert into password_resets(token_hash,user_id,expires_at) values ($1,$2,now()+interval '30 minutes')",
      [tokenHash, userId],
    );
  }
  /** One use only. Null when it is unknown, used or expired. */
  async consume(q: Q, tokenHash: Buffer) {
    const r = await q.query(
      "update password_resets set used_at=now() where token_hash=$1 and used_at is null and expires_at>now() returning user_id",
      [tokenHash],
    );
    return (r.rows[0]?.user_id as string | undefined) ?? null;
  }
}
