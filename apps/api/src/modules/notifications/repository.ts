import type { Q } from "../../kernel/db.js";
import type { PushAddress, PushMessage } from "../../kernel/ports.js";
import type { Mail } from "./templates.js";

export class NotificationRepository {
  /** Written in the same transaction as the change it announces. dedupe_key makes each message once only. */
  write(q: Q, type: string, dedupeKey: string, to: string, m: Mail) {
    return q.query(
      "insert into outbox(type,dedupe_key,payload) values ($1,$2,$3) on conflict (dedupe_key) do nothing",
      [type, dedupeKey, JSON.stringify({ to, ...m })],
    );
  }

  /** A text goes the same way as an email: in the transaction, once, by its key. */
  writeText(q: Q, type: string, dedupeKey: string, to: string, channel: string, text: string) {
    return q.query(
      "insert into outbox(type,dedupe_key,payload) values ($1,$2,$3) on conflict (dedupe_key) do nothing",
      [type, dedupeKey, JSON.stringify({ to, channel, text })],
    );
  }

  /** News for phones only: no email goes out with it. */
  writePush(q: Q, type: string, dedupeKey: string, users: string[], push: PushMessage) {
    return q.query(
      "insert into outbox(type,dedupe_key,payload) values ($1,$2,$3) on conflict (dedupe_key) do nothing",
      [type, dedupeKey, JSON.stringify({ users, push })],
    );
  }

  async lockUnpublished(q: Q, limit = 100) {
    const r = await q.query(
      "select id from outbox where published_at is null order by created_at limit $1 for update skip locked",
      [limit],
    );
    return r.rows.map((x) => x.id as string);
  }
  markPublished(q: Q, id: string) {
    return q.query("update outbox set published_at=now() where id=$1", [id]);
  }

  async message(q: Q, id: string) {
    const r = await q.query("select id,type,payload from outbox where id=$1", [id]);
    return r.rows[0] as
      | {
          id: string;
          type: string;
          payload: Mail & { to: string; channel?: "sms" | "whatsapp"; users?: string[] };
        }
      | undefined;
  }
  /** One row per message. Returns false if it has already been sent. */
  async beginDelivery(q: Q, outboxId: string) {
    await q.query("insert into email_deliveries(outbox_id) values ($1) on conflict (outbox_id) do nothing", [outboxId]);
    const r = await q.query(
      "update email_deliveries set attempts=attempts+1 where outbox_id=$1 and status='pending' returning outbox_id",
      [outboxId],
    );
    return (r.rowCount ?? 0) > 0;
  }
  markSent(q: Q, outboxId: string) {
    return q.query("update email_deliveries set status='sent', sent_at=now() where outbox_id=$1", [outboxId]);
  }

  // ---- phones ----
  /** A phone belongs to whoever last signed in on it. */
  savePush(q: Q, userId: string, p: PushAddress) {
    return q.query(
      `insert into push_subscriptions(endpoint,user_id,p256dh,auth) values ($1,$2,$3,$4)
       on conflict (endpoint) do update set user_id=$2,p256dh=$3,auth=$4`,
      [p.endpoint, userId, p.p256dh, p.auth],
    );
  }
  removePush(q: Q, userId: string, endpoint: string) {
    return q.query("delete from push_subscriptions where endpoint=$1 and user_id=$2", [endpoint, userId]);
  }
  forgetPush(q: Q, endpoint: string) {
    return q.query("delete from push_subscriptions where endpoint=$1", [endpoint]);
  }
  async phonesOf(q: Q, userIds: string[]) {
    const r = await q.query("select endpoint,p256dh,auth from push_subscriptions where user_id=any($1)", [userIds]);
    return r.rows as PushAddress[];
  }
  async phonesByEmail(q: Q, email: string) {
    const r = await q.query(
      "select p.endpoint,p.p256dh,p.auth from push_subscriptions p join users u on u.id=p.user_id where u.email=$1",
      [email],
    );
    return r.rows as PushAddress[];
  }

  /** A pot on its way to someone with nowhere to send it: 7 days, 3 days and 1 day before. Cash circles need no bank. */
  async potsNeedingAccount(q: Q, today: string) {
    const r = await q.query(
      `select y.id as cycle_id,y.due_on,c.name,u.email,u.notify,($1::date+7=y.due_on) as seven,($1::date+3=y.due_on) as three,
              c.contribution_minor*(select count(*) from memberships x where x.circle_id=c.id) as pot
       from cycles y join circles c on c.id=y.circle_id and c.status='running' and c.money_mode='online'
       join users u on u.id=y.recipient_id
       where y.status<>'paid_out' and u.account_last4 is null and y.due_on in ($1::date+7,$1::date+3,$1::date+1)`,
      [today],
    );
    return r.rows;
  }

  async dueReminders(q: Q, today: string) {
    const r = await q.query(
      `select y.id as cycle_id,y.circle_id,y.number,y.due_on,c.name,c.contribution_minor,u.id as user_id,u.email,u.notify,u.phone,u.text_channel,
              ($1::date+3)=y.due_on as three,($1::date+1)=y.due_on as one
       from cycles y join circles c on c.id=y.circle_id join memberships m on m.circle_id=c.id join users u on u.id=m.user_id
       where y.status='open' and y.due_on in ($1::date+3,$1::date+1,$1::date)
         and not exists (select 1 from contributions p where p.cycle_id=y.id and p.user_id=u.id and p.status='paid')`,
      [today],
    );
    return r.rows;
  }
}
