import type { SessionUser } from "../../kernel/http.js";
import type { Q } from "../../kernel/db.js";

export const SESSION_USER_COLUMNS =
  "u.id,u.name,u.email,u.language,u.notify,u.bank_code,u.account_last4,u.account_name,u.recipient_code,u.card_label,u.totp_enabled_at,u.photo is not null as has_photo,u.phone,u.text_channel,u.identity_status,u.password_hash is not null as has_password";

export class UserRepository {
  async credentialsByEmail(q: Q, email: string) {
    const r = await q.query("select id,password_hash,totp_enabled_at from users where email=$1", [email]);
    return r.rows[0] as { id: string; password_hash: string | null; totp_enabled_at: string | null } | undefined;
  }
  async existsByEmail(q: Q, email: string) {
    return ((await q.query("select 1 from users where email=$1", [email])).rowCount ?? 0) > 0;
  }
  async idByEmail(q: Q, email: string) {
    return (await q.query("select id from users where email=$1", [email])).rows[0]?.id as string | undefined;
  }
  async passwordHash(q: Q, id: string) {
    return (await q.query("select password_hash from users where id=$1", [id])).rows[0].password_hash as string | null;
  }
  async emailOf(q: Q, id: string) {
    return (await q.query("select email from users where id=$1", [id])).rows[0].email as string;
  }
  async nameOf(q: Q, id: string) {
    return (await q.query("select name from users where id=$1", [id])).rows[0]?.name as string | undefined;
  }
  /** Null when the email was taken in the meantime. */
  async insert(q: Q, u: { email: string; name: string; language?: string; googleSub?: string }) {
    const r = await q.query(
      `insert into users(email,name,language,google_sub) values ($1,$2,coalesce($3,'en'),$4)
       on conflict (email) do nothing returning id`,
      [u.email, u.name, u.language ?? null, u.googleSub ?? null],
    );
    return (r.rows[0]?.id as string | undefined) ?? null;
  }
  async byGoogle(q: Q, sub: string) {
    const r = await q.query("select id,totp_enabled_at from users where google_sub=$1", [sub]);
    return r.rows[0] as { id: string; totp_enabled_at: string | null } | undefined;
  }
  linkGoogle(q: Q, id: string, sub: string) {
    return q.query("update users set google_sub=$2 where id=$1", [id, sub]);
  }
  setPassword(q: Q, id: string, hash: string) {
    return q.query("update users set password_hash=$2 where id=$1", [id, hash]);
  }
  updateProfile(q: Q, id: string, p: { name?: string; language?: string }) {
    return q.query("update users set name=coalesce($2,name), language=coalesce($3,language) where id=$1", [
      id,
      p.name ?? null,
      p.language ?? null,
    ]);
  }
  setNotify(q: Q, id: string, prefs: object) {
    return q.query("update users set notify=$2 where id=$1", [id, JSON.stringify(prefs)]);
  }
  setPayoutAccount(
    q: Q,
    id: string,
    a: { bankCode: string; accountEnc: string; last4: string; accountName: string; recipientCode: string },
  ) {
    return q.query(
      "update users set bank_code=$2,account_enc=$3,account_last4=$4,account_name=$5,recipient_code=$6 where id=$1",
      [id, a.bankCode, a.accountEnc, a.last4, a.accountName, a.recipientCode],
    );
  }
  resetIdentity(q: Q, id: string) {
    return q.query("update users set identity_status='none' where id=$1", [id]);
  }
  setCard(q: Q, id: string, authEnc: string, label: string) {
    return q.query("update users set card_auth_enc=$2,card_label=$3 where id=$1", [id, authEnc, label]);
  }
  clearCard(q: Q, id: string) {
    return q.query("update users set card_auth_enc=null,card_label=null where id=$1", [id]);
  }
  turnOffAutopay(q: Q, id: string) {
    return q.query("update memberships set autopay=false where user_id=$1", [id]);
  }
  setPendingTotp(q: Q, id: string, enc: string) {
    return q.query("update users set totp_enc=$2 where id=$1", [id, enc]);
  }
  async totpEnc(q: Q, id: string) {
    return (await q.query("select totp_enc from users where id=$1", [id])).rows[0]?.totp_enc as
      | string
      | null
      | undefined;
  }
  enableTotp(q: Q, id: string, recoveryHashes: string[]) {
    return q.query("update users set totp_enabled_at=now(),recovery_hashes=$2 where id=$1", [id, recoveryHashes]);
  }
  disableTotp(q: Q, id: string) {
    return q.query("update users set totp_enc=null,totp_enabled_at=null,recovery_hashes='{}' where id=$1", [id]);
  }
  async consumeRecovery(q: Q, id: string, hash: string) {
    const r = await q.query(
      "update users set recovery_hashes=array_remove(recovery_hashes,$2) where id=$1 and $2=any(recovery_hashes) returning id",
      [id, hash],
    );
    return (r.rowCount ?? 0) > 0;
  }
  markActivitySeen(q: Q, id: string) {
    return q.query("update users set activity_seen_at=now() where id=$1", [id]);
  }
}

export type { SessionUser };
