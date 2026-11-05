import type { Q } from "../../kernel/db.js";

export type RecordRow = {
  name: string;
  since: string;
  on_time: number;
  late: number;
  missed: number;
  open_debts: number;
  circles_finished: number;
  pots_received: number;
};

export class TrustRepository {
  /** One person's whole history, as counts. It names no circle and no other member. */
  async recordFor(q: Q, userId: string) {
    const r = await q.query(
      `select u.name,u.created_at as since,
         (select count(*) from contributions p join cycles y on y.id=p.cycle_id
           where p.user_id=u.id and p.status='paid' and (p.paid_at at time zone 'Africa/Lagos')::date<=y.due_on)::int as on_time,
         (select count(*) from contributions p join cycles y on y.id=p.cycle_id
           where p.user_id=u.id and p.status='paid' and (p.paid_at at time zone 'Africa/Lagos')::date>y.due_on)::int as late,
         (select count(*) from missed_payments x where x.user_id=u.id and x.settled_how is distinct from 'paid_late')::int as missed,
         (select count(*) from missed_payments x where x.user_id=u.id and x.status='open')::int as open_debts,
         (select count(*) from memberships m join circles c on c.id=m.circle_id where m.user_id=u.id and c.status='finished')::int as circles_finished,
         (select count(*) from cycles y where y.recipient_id=u.id and y.status='paid_out')::int as pots_received
       from users u where u.id=$1`,
      [userId],
    );
    return r.rows[0] as RecordRow | undefined;
  }

  async createShare(q: Q, userId: string, tokenHash: string, days: number) {
    const r = await q.query(
      "insert into record_shares(user_id,token_hash,expires_at) values ($1,$2,now()+make_interval(days=>$3)) returning id,expires_at",
      [userId, tokenHash, days],
    );
    return r.rows[0] as { id: string; expires_at: string };
  }
  async shares(q: Q, userId: string) {
    const r = await q.query(
      `select id,expires_at,views,created_at from record_shares
       where user_id=$1 and revoked_at is null and expires_at>now() order by created_at desc`,
      [userId],
    );
    return r.rows;
  }
  revokeShare(q: Q, userId: string, id: string) {
    return q.query("update record_shares set revoked_at=now() where id=$1 and user_id=$2", [id, userId]);
  }
  /** Counting the view is how the owner sees their link has been used. */
  async openShare(q: Q, tokenHash: string) {
    const r = await q.query(
      `update record_shares set views=views+1 where token_hash=$1 and revoked_at is null and expires_at>now()
       returning user_id,expires_at`,
      [tokenHash],
    );
    return r.rows[0] as { user_id: string; expires_at: string } | undefined;
  }

  /** A paid contribution, to its own payer. */
  async contributionForPayer(q: Q, reference: string, userId: string) {
    const r = await q.query(
      `select p.id,p.reference,p.amount_minor,p.fee_minor,p.paid_at,c.name as circle,y.number,y.circle_id,u.name as payer,
              (p.paid_at at time zone 'Africa/Lagos')::date<=y.due_on as on_time
       from contributions p join cycles y on y.id=p.cycle_id join circles c on c.id=y.circle_id join users u on u.id=p.user_id
       where p.reference=$1 and p.user_id=$2 and p.status='paid'`,
      [reference, userId],
    );
    return r.rows[0];
  }
  async contributionById(q: Q, id: string) {
    const r = await q.query(
      `select p.id,p.reference,p.amount_minor,p.paid_at,c.name as circle,y.number,u.name as payer
       from contributions p join cycles y on y.id=p.cycle_id join circles c on c.id=y.circle_id join users u on u.id=p.user_id
       where p.id=$1 and p.status='paid'`,
      [id],
    );
    return r.rows[0];
  }
  async potForRecipient(q: Q, reference: string, userId: string) {
    const r = await q.query(
      `select y.id,y.transfer_code,y.net_minor,y.holdback_minor,y.deducted_minor,y.paid_out_at,y.payout_attempt,c.name as circle,y.number,y.circle_id,u.name as payer
       from cycles y join circles c on c.id=y.circle_id join users u on u.id=y.recipient_id
       where y.recipient_id=$2 and y.status='paid_out' and (y.transfer_code=$1 or y.id::text=$1)`,
      [reference, userId],
    );
    return r.rows[0];
  }
  async potById(q: Q, id: string) {
    const r = await q.query(
      `select y.id,y.net_minor,y.paid_out_at,y.payout_attempt,c.name as circle,y.number,u.name as payer
       from cycles y join circles c on c.id=y.circle_id join users u on u.id=y.recipient_id
       where y.id=$1 and y.status='paid_out'`,
      [id],
    );
    return r.rows[0];
  }
  async isMember(q: Q, circleId: string, userId: string) {
    const r = await q.query("select 1 from memberships where circle_id=$1 and user_id=$2", [circleId, userId]);
    return (r.rowCount ?? 0) > 0;
  }
}
