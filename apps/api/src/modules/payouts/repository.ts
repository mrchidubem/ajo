import type { Q } from "../../kernel/db.js";

export type PayoutCycle = {
  id: string;
  circle_id: string;
  number: number;
  status: "open" | "paying" | "paid_out";
  payout_attempt: number;
  transfer_code: string | null;
  recipient_id: string;
  circle_name: string;
  recipient_name: string;
  recipient_email: string;
  recipient_code: string | null;
  recipient_identity: string;
  recipient_notify: Record<string, boolean>;
  owner_email: string;
  pot_minor: number;
  net_minor: number | null;
  money_mode: "online" | "cash";
};

const CYCLE = `select y.id,y.circle_id,y.number,y.status,y.payout_attempt,y.transfer_code,y.recipient_id,y.net_minor,c.money_mode,c.name as circle_name,
    u.name as recipient_name,u.email as recipient_email,u.recipient_code,u.identity_status as recipient_identity,u.notify as recipient_notify,o.email as owner_email,
    (select coalesce(sum(p.amount_minor),0)::bigint from contributions p where p.cycle_id=y.id and p.status='paid')
      +(select coalesce(sum(x.covered_minor),0)::bigint from missed_payments x where x.cycle_id=y.id) as pot_minor
  from cycles y join circles c on c.id=y.circle_id join users u on u.id=y.recipient_id join users o on o.id=c.owner_id`;

// everyone has paid, or has been recorded as missing it after the grace days
const EVERYONE_PAID = `not exists (select 1 from memberships m where m.circle_id=y.circle_id
    and not exists (select 1 from contributions p where p.cycle_id=y.id and p.user_id=m.user_id and p.status='paid')
    and not exists (select 1 from missed_payments x where x.cycle_id=y.id and x.user_id=m.user_id))`;

export class PayoutRepository {
  async find(q: Q, id: string) {
    return (await q.query(`${CYCLE} where y.id=$1`, [id])).rows[0] as PayoutCycle | undefined;
  }
  async isFullyPaid(q: Q, id: string) {
    const r = await q.query(`select 1 from cycles y where y.id=$1 and ${EVERYONE_PAID}`, [id]);
    return (r.rowCount ?? 0) > 0;
  }
  /** One row means this worker owns the payout. Zero means stop: someone else has it, or it isn't ready. */
  async claim(q: Q, id: string) {
    const r = await q.query(
      `update cycles y set status='paying',claimed_at=now(),payout_attempt=payout_attempt+1
       where y.id=$1 and y.status='open' and ${EVERYONE_PAID} returning y.id`,
      [id],
    );
    return (r.rowCount ?? 0) > 0;
  }
  freezePot(q: Q, id: string, p: { netMinor: number; holdbackMinor: number; deductedMinor: number }) {
    return q.query("update cycles set net_minor=$2,holdback_minor=$3,deducted_minor=$4 where id=$1", [
      id,
      p.netMinor,
      p.holdbackMinor,
      p.deductedMinor,
    ]);
  }
  setTransferCode(q: Q, id: string, code: string) {
    return q.query("update cycles set transfer_code=$2 where id=$1", [id, code]);
  }
  async markPaidOut(q: Q, id: string, code: string | null) {
    const r = await q.query(
      "update cycles set status='paid_out',paid_out_at=now(),transfer_code=coalesce($2,transfer_code) where id=$1 and status='paying'",
      [id, code],
    );
    return (r.rowCount ?? 0) > 0;
  }
  /** Keeps claimed_at, so the sweep waits before trying again. */
  async reopen(q: Q, id: string) {
    const r = await q.query("update cycles set status='open',transfer_code=null where id=$1 and status='paying'", [id]);
    return (r.rowCount ?? 0) > 0;
  }
  finishCircleIfDone(q: Q, circleId: string) {
    return q.query(
      "update circles set status='finished' where id=$1 and status='running' and not exists (select 1 from cycles where circle_id=$1 and status<>'paid_out')",
      [circleId],
    );
  }
  /** Ready to pay, and not tried in the last hour. Each circle pays its earliest cycle first. */
  async readyToPay(q: Q, maxAttempts: number) {
    const r = await q.query(
      `select y.id,y.payout_attempt from cycles y join circles cc on cc.id=y.circle_id and cc.money_mode='online'
       where y.status='open' and ${EVERYONE_PAID}
         and (y.claimed_at is null or y.claimed_at<now()-interval '1 hour')
         and y.number=(select min(z.number) from cycles z where z.circle_id=y.circle_id and z.status<>'paid_out')
         and y.payout_attempt<=$1
       limit 200`,
      [maxAttempts],
    );
    return r.rows as { id: string; payout_attempt: number }[];
  }
  async stuck(q: Q, minutes: number) {
    const r = await q.query(
      "select id from cycles where status='paying' and claimed_at<now()-make_interval(mins=>$1) limit 200",
      [minutes],
    );
    return r.rows.map((x) => x.id as string);
  }
}
