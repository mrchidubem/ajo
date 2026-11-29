import type { Q } from "../../kernel/db.js";

export class AccountRepository {
  // ---- email ----
  async emailTaken(q: Q, email: string) {
    return ((await q.query("select 1 from users where email=$1", [email])).rowCount ?? 0) > 0;
  }
  /** False if the address was taken in the meantime. */
  async setEmail(q: Q, id: string, email: string) {
    const r = await q.query(
      "update users set email=$2 where id=$1 and not exists (select 1 from users where email=$2)",
      [id, email],
    );
    return (r.rowCount ?? 0) > 0;
  }

  // ---- photo ----
  setPhoto(q: Q, id: string, photo: Buffer | null, type: string | null) {
    return q.query("update users set photo=$2,photo_type=$3 where id=$1", [id, photo, type]);
  }
  /** Only yours, or someone you share a circle with. No row means no answer. */
  async photoFor(q: Q, viewerId: string, userId: string) {
    const r = await q.query(
      `select u.photo,u.photo_type from users u where u.id=$2 and u.photo is not null and (u.id=$1 or exists (
         select 1 from memberships a join memberships b on a.circle_id=b.circle_id where a.user_id=$1 and b.user_id=$2))`,
      [viewerId, userId],
    );
    return r.rows[0] as { photo: Buffer; photo_type: string } | undefined;
  }

  // ---- saved card or bank mandate ----
  insertMethodChange(q: Q, reference: string, userId: string, kind: string) {
    return q.query("insert into payment_method_changes(reference,user_id,kind) values ($1,$2,$3)", [
      reference,
      userId,
      kind,
    ]);
  }
  async methodChange(q: Q, reference: string, lock = false) {
    const r = await q.query(`select * from payment_method_changes where reference=$1 ${lock ? "for update" : ""}`, [
      reference,
    ]);
    return r.rows[0] as { reference: string; user_id: string; kind: string; status: string } | undefined;
  }
  finishMethodChange(q: Q, reference: string, status: string) {
    return q.query("update payment_method_changes set status=$2 where reference=$1", [reference, status]);
  }

  // ---- phone ----
  setPhone(q: Q, id: string, phone: string, channel: string) {
    return q.query("update users set phone=$2,phone_verified_at=now(),text_channel=$3 where id=$1", [
      id,
      phone,
      channel,
    ]);
  }
  clearPhone(q: Q, id: string) {
    return q.query("update users set phone=null,phone_verified_at=null,text_channel='off' where id=$1", [id]);
  }

  // ---- identity ----
  async identityInput(q: Q, id: string) {
    const r = await q.query("select email,name,bank_code,account_enc,customer_code from users where id=$1", [id]);
    return r.rows[0] as {
      email: string;
      name: string;
      bank_code: string | null;
      account_enc: string | null;
      customer_code: string | null;
    };
  }
  setIdentity(q: Q, id: string, status: string, customerCode: string | null) {
    return q.query(
      "update users set identity_status=$2,identity_checked_at=now(),customer_code=coalesce($3,customer_code) where id=$1",
      [id, status, customerCode],
    );
  }
  async setIdentityByCustomer(q: Q, customerCode: string, status: string) {
    const r = await q.query(
      "update users set identity_status=$2,identity_checked_at=now() where customer_code=$1 returning id",
      [customerCode, status],
    );
    return r.rows[0]?.id as string | undefined;
  }

  // ---- your data ----
  async exportAll(q: Q, id: string) {
    const one = async (sql: string) => (await q.query(sql, [id])).rows;
    return {
      profile: (
        await one(
          "select id,email,name,language,notify,account_last4,account_name,bank_code,card_label,phone,text_channel,identity_status,created_at from users where id=$1",
        )
      )[0],
      circles: await one(
        "select c.id,c.name,c.status,c.contribution_minor,c.frequency,m.payout_position,m.joined_at from memberships m join circles c on c.id=m.circle_id where m.user_id=$1",
      ),
      payments: await one(
        "select p.reference,p.amount_minor,p.fee_minor,p.status,p.channel,p.paid_at,p.created_at from contributions p where p.user_id=$1 order by p.created_at",
      ),
      potsReceived: await one(
        "select y.id,y.number,y.net_minor,y.holdback_minor,y.deducted_minor,y.paid_out_at from cycles y where y.recipient_id=$1 and y.status='paid_out'",
      ),
      missedPayments: await one(
        "select cycle_id,amount_minor,covered_minor,owed_minor,status,settled_how,created_at from missed_payments where user_id=$1",
      ),
      messages: await one(
        "select circle_id,from_id,to_id,body,created_at from circle_messages where from_id=$1 or to_id=$1 order by created_at",
      ),
      supportReports: await one("select reference,message,created_at from support_reports where user_id=$1"),
      disputes: await one("select cycle_id,reference,message,status,created_at from disputes where user_id=$1"),
      goals: await one("select name,target_minor,by_date,created_at from goals where user_id=$1"),
      devices: await one(
        "select user_agent,created_at,last_seen_at from sessions where user_id=$1 and revoked_at is null",
      ),
      activity: await one("select action,target,at from audit_log where actor_id=$1 order by id desc limit 1000"),
    };
  }
  async blocksDeletion(q: Q, id: string) {
    const r = await q.query(
      `select exists (select 1 from memberships m join circles c on c.id=m.circle_id where m.user_id=$1 and c.status='running')
           or exists (select 1 from circles c where c.owner_id=$1 and c.status='forming')
           or exists (select 1 from missed_payments x where x.user_id=$1 and x.status='open')
           or exists (select 1 from money_out o where o.user_id=$1 and o.status<>'sent') as blocked`,
      [id],
    );
    return r.rows[0].blocked as boolean;
  }
  /**
   * The ledger, receipts and audit log stay, because they are other people's money and the law asks us to keep them.
   * Who it was doesn't: every personal field goes, and the name left behind says only that.
   */
  async anonymise(q: Q, id: string) {
    await q.query(
      "delete from memberships m using circles c where c.id=m.circle_id and m.user_id=$1 and c.status='forming'",
      [id],
    );
    await q.query("delete from goals where user_id=$1", [id]);
    await q.query("delete from record_shares where user_id=$1", [id]);
    await q.query("delete from circle_messages where from_id=$1 or to_id=$1", [id]);
    await q.query(
      `update users set email='deleted-'||id||'@deleted.invalid',name='Deleted member',password_hash='!',
         photo=null,photo_type=null,phone=null,phone_verified_at=null,text_channel='off',
         bank_code=null,account_enc=null,account_last4=null,account_name=null,recipient_code=null,
         card_auth_enc=null,card_label=null,totp_enc=null,totp_enabled_at=null,recovery_hashes='{}',
         customer_code=null,identity_status='none',deleted_at=now() where id=$1`,
      [id],
    );
  }

  // ---- goals ----
  async insertGoal(q: Q, userId: string, g: { name: string; targetMinor: number; byDate: string }) {
    const r = await q.query("insert into goals(user_id,name,target_minor,by_date) values ($1,$2,$3,$4) returning id", [
      userId,
      g.name,
      g.targetMinor,
      g.byDate,
    ]);
    return r.rows[0].id as string;
  }
  async goals(q: Q, userId: string) {
    const r = await q.query("select id,name,target_minor,by_date from goals where user_id=$1 order by by_date", [
      userId,
    ]);
    return r.rows as { id: string; name: string; target_minor: number; by_date: string }[];
  }
  removeGoal(q: Q, userId: string, id: string) {
    return q.query("delete from goals where id=$1 and user_id=$2", [id, userId]);
  }
  /** Pots still to come for this person, whichever circle they are in. */
  async myComingPots(q: Q, userId: string) {
    const r = await q.query(
      `select y.due_on,c.name,c.id as circle_id,c.contribution_minor*(select count(*) from memberships x where x.circle_id=c.id) as pot
       from cycles y join circles c on c.id=y.circle_id where y.recipient_id=$1 and y.status<>'paid_out' order by y.due_on`,
      [userId],
    );
    return r.rows as { due_on: string; name: string; circle_id: string; pot: string | number }[];
  }

  // ---- messages to the owner ----
  async messageContext(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      "select c.name,c.owner_id from circles c join memberships m on m.circle_id=c.id and m.user_id=$2 where c.id=$1",
      [circleId, userId],
    );
    return r.rows[0] as { name: string; owner_id: string } | undefined;
  }
  async personInCircle(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      "select u.id,u.name,u.email,u.notify from memberships m join users u on u.id=m.user_id where m.circle_id=$1 and m.user_id=$2",
      [circleId, userId],
    );
    return r.rows[0] as { id: string; name: string; email: string; notify: Record<string, boolean> } | undefined;
  }
  async insertMessage(q: Q, m: { circleId: string; fromId: string; toId: string; body: string; fileId?: string }) {
    if (m.fileId) {
      const free = await q.query(
        `select 1 from chat_files f where f.id=$1 and f.circle_id=$2 and f.user_id=$3
           and not exists (select 1 from circle_messages x where x.file_id=f.id)`,
        [m.fileId, m.circleId, m.fromId],
      );
      if (!free.rowCount) return null;
    }
    const r = await q.query(
      "insert into circle_messages(circle_id,from_id,to_id,body,file_id) values ($1,$2,$3,$4,$5) returning id",
      [m.circleId, m.fromId, m.toId, m.body, m.fileId ?? null],
    );
    return r.rows[0].id as string;
  }
  /** Only your own conversations: a member never sees what another member wrote to the owner. */
  async messages(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      // the newest 500, oldest first: a long conversation never hides what was just said
      `select * from (select m.id,m.from_id,f.name as from_name,m.to_id,t.name as to_name,m.body,m.created_at,m.read_at,
              cf.id as file_id,cf.name as file_name,cf.type as file_type,cf.size as file_size
         from circle_messages m join users f on f.id=m.from_id join users t on t.id=m.to_id
         left join chat_files cf on cf.id=m.file_id
         where m.circle_id=$1 and (m.from_id=$2 or m.to_id=$2) order by m.created_at desc limit 500) x
       order by created_at`,
      [circleId, userId],
    );
    return r.rows;
  }
  /** Marks what was sent to you as read, and says who sent it, so they can see "Seen". */
  async markRead(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      "update circle_messages set read_at=now() where circle_id=$1 and to_id=$2 and read_at is null returning from_id",
      [circleId, userId],
    );
    return [...new Set(r.rows.map((x) => x.from_id as string))];
  }
  async messageById(q: Q, id: string) {
    const r = await q.query(
      `select m.id,m.from_id,f.name as from_name,m.to_id,t.name as to_name,m.body,m.created_at,m.read_at,
              cf.id as file_id,cf.name as file_name,cf.type as file_type,cf.size as file_size
       from circle_messages m join users f on f.id=m.from_id join users t on t.id=m.to_id
       left join chat_files cf on cf.id=m.file_id where m.id=$1`,
      [id],
    );
    return r.rows[0];
  }

  // ---- texts ----
  async textContacts(q: Q, userIds: string[]) {
    const r = await q.query(
      "select id,phone,text_channel from users where id=any($1) and text_channel<>'off' and phone is not null",
      [userIds],
    );
    return r.rows as { id: string; phone: string; text_channel: "sms" | "whatsapp" }[];
  }
  async circleDate(q: Q, circleId: string) {
    return (await q.query("select name from circles where id=$1", [circleId])).rows[0]?.name as string | undefined;
  }
}
