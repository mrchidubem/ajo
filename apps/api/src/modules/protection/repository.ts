import type { Q } from "../../kernel/db.js";

const CURRENT = "y.number=(select min(z.number) from cycles z where z.circle_id=y.circle_id and z.status<>'paid_out')";

export type MissRow = {
  id: string;
  circle_id: string;
  cycle_id: string;
  user_id: string;
  creditor_id: string;
  amount_minor: number;
  covered_minor: number;
  owed_minor: number;
  status: "open" | "settled";
  settled_how: string | null;
  created_at: string;
};

export type OverdueMember = {
  cycle_id: string;
  circle_id: string;
  number: number;
  recipient_id: string;
  recipient_email: string;
  recipient_notify: Record<string, boolean>;
  name: string;
  contribution_minor: number;
  money_mode: "online" | "cash";
  user_id: string;
  user_name: string;
  email: string;
  notify: Record<string, boolean>;
};

export type MoneyOutRow = {
  id: string;
  circle_id: string;
  user_id: string;
  amount_minor: number;
  reason: "holdback_release" | "makeup";
  status: "queued" | "sending" | "sent";
  attempts: number;
  transfer_code: string | null;
  recipient_code: string | null;
  recipient_name: string;
  recipient_email: string;
  circle_name: string;
};

const OUT = `select o.id,o.circle_id,o.user_id,o.amount_minor,o.reason,o.status,o.attempts,o.transfer_code,
    u.recipient_code,u.name as recipient_name,u.email as recipient_email,c.name as circle_name
  from money_out o join users u on u.id=o.user_id join circles c on c.id=o.circle_id`;

export class ProtectionRepository {
  /** Past the due date and the grace days, not paid, not already recorded, and not waiting on a dispute. */
  async overdueUnpaid(q: Q, today: string) {
    const r = await q.query(
      `select y.id as cycle_id,y.circle_id,y.number,y.recipient_id,c.name,c.contribution_minor,c.money_mode,
              ru.email as recipient_email,ru.notify as recipient_notify,
              u.id as user_id,u.name as user_name,u.email,u.notify
       from cycles y join circles c on c.id=y.circle_id and c.status='running'
       join memberships m on m.circle_id=c.id join users u on u.id=m.user_id join users ru on ru.id=y.recipient_id
       where y.status='open' and ${CURRENT} and y.due_on+c.grace_days<$1::date
         and not exists (select 1 from contributions p where p.cycle_id=y.id and p.user_id=u.id and p.status='paid')
         and not exists (select 1 from missed_payments x where x.cycle_id=y.id and x.user_id=u.id)
         and not exists (select 1 from disputes d where d.cycle_id=y.id and d.user_id=u.id and d.status='open')
       order by c.id,y.number,m.payout_position limit 500`,
      [today],
    );
    return r.rows as OverdueMember[];
  }

  lockCircle(q: Q, circleId: string) {
    return q.query("select id from circles where id=$1 for update", [circleId]);
  }
  async hasPaid(q: Q, cycleId: string, userId: string) {
    const r = await q.query("select 1 from contributions where cycle_id=$1 and user_id=$2 and status='paid'", [
      cycleId,
      userId,
    ]);
    return (r.rowCount ?? 0) > 0;
  }

  /** Null if this cycle already has a row for this member. */
  async insertMiss(
    q: Q,
    m: {
      circleId: string;
      cycleId: string;
      userId: string;
      creditorId: string;
      amountMinor: number;
      coveredMinor: number;
      owedMinor: number;
      status: "open" | "settled";
      how: string | null;
    },
  ) {
    const r = await q.query(
      `insert into missed_payments(circle_id,cycle_id,user_id,creditor_id,amount_minor,covered_minor,owed_minor,status,settled_how,settled_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,case when $8='settled' then now() end)
       on conflict (cycle_id,user_id) do nothing returning id`,
      [m.circleId, m.cycleId, m.userId, m.creditorId, m.amountMinor, m.coveredMinor, m.owedMinor, m.status, m.how],
    );
    return (r.rows[0]?.id as string | undefined) ?? null;
  }
  async missFor(q: Q, cycleId: string, userId: string, lock = false) {
    const r = await q.query(
      `select * from missed_payments where cycle_id=$1 and user_id=$2 ${lock ? "for update" : ""}`,
      [cycleId, userId],
    );
    return r.rows[0] as MissRow | undefined;
  }
  /** Oldest first: whoever has waited longest is paid first. */
  async openDebts(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      "select * from missed_payments where circle_id=$1 and user_id=$2 and status='open' order by created_at for update",
      [circleId, userId],
    );
    return r.rows as MissRow[];
  }
  reduceOwed(q: Q, id: string, payMinor: number, how: string) {
    return q.query(
      `update missed_payments set owed_minor=owed_minor-$2,
         status=case when owed_minor-$2=0 then 'settled' else status end,
         settled_how=case when owed_minor-$2=0 then $3 else settled_how end,
         settled_at=case when owed_minor-$2=0 then now() else settled_at end
       where id=$1`,
      [id, payMinor, how],
    );
  }
  settleLate(q: Q, id: string, coveredMinor: number) {
    return q.query(
      "update missed_payments set status='settled',settled_how='paid_late',settled_at=now(),owed_minor=0,covered_minor=$2 where id=$1",
      [id, coveredMinor],
    );
  }
  /** Does this person still owe anything anywhere? It stops them joining or starting another circle. */
  async hasOpenDebt(q: Q, userId: string) {
    const r = await q.query("select 1 from missed_payments where user_id=$1 and status='open' limit 1", [userId]);
    return (r.rowCount ?? 0) > 0;
  }

  // ---- holdbacks ----
  async holdback(q: Q, circleId: string, userId: string, lock = false) {
    const r = await q.query(
      `select held_minor,covered_minor,released_minor from holdbacks where circle_id=$1 and user_id=$2 ${lock ? "for update" : ""}`,
      [circleId, userId],
    );
    const h = r.rows[0] as { held_minor: number; covered_minor: number; released_minor: number } | undefined;
    return h ? h.held_minor - h.covered_minor - h.released_minor : 0;
  }
  addHeld(q: Q, circleId: string, userId: string, amount: number) {
    return q.query(
      `insert into holdbacks(circle_id,user_id,held_minor) values ($1,$2,$3)
       on conflict (circle_id,user_id) do update set held_minor=holdbacks.held_minor+excluded.held_minor`,
      [circleId, userId, amount],
    );
  }
  /** Negative when a late payment puts cover back. */
  addCovered(q: Q, circleId: string, userId: string, amount: number) {
    return q.query("update holdbacks set covered_minor=covered_minor+$3 where circle_id=$1 and user_id=$2", [
      circleId,
      userId,
      amount,
    ]);
  }
  addReleased(q: Q, circleId: string, userId: string, amount: number) {
    return q.query("update holdbacks set released_minor=released_minor+$3 where circle_id=$1 and user_id=$2", [
      circleId,
      userId,
      amount,
    ]);
  }
  /** Cycles this person has neither paid nor been marked as missing: what they can still fail to pay. */
  async cyclesStillToPay(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      `select count(*)::int as n from cycles y where y.circle_id=$1
         and not exists (select 1 from contributions p where p.cycle_id=y.id and p.user_id=$2 and p.status='paid')
         and not exists (select 1 from missed_payments x where x.cycle_id=y.id and x.user_id=$2)`,
      [circleId, userId],
    );
    return r.rows[0].n as number;
  }
  async cyclesAfter(q: Q, circleId: string, number: number) {
    const r = await q.query("select count(*)::int as n from cycles where circle_id=$1 and number>$2", [
      circleId,
      number,
    ]);
    return r.rows[0].n as number;
  }
  async cyclesOpen(q: Q, circleId: string) {
    const r = await q.query("select count(*)::int as n from cycles where circle_id=$1 and status<>'paid_out'", [
      circleId,
    ]);
    return r.rows[0].n as number;
  }
  async circleRules(q: Q, circleId: string) {
    const r = await q.query("select contribution_minor,holdback_pct,money_mode,name from circles where id=$1", [
      circleId,
    ]);
    return r.rows[0] as {
      contribution_minor: number;
      holdback_pct: number;
      money_mode: "online" | "cash";
      name: string;
    };
  }
  async memberIds(q: Q, circleId: string) {
    const r = await q.query("select user_id from memberships where circle_id=$1", [circleId]);
    return r.rows.map((x) => x.user_id as string);
  }
  async contacts(q: Q, circleId: string) {
    const r = await q.query(
      "select u.id,u.email,u.notify,c.name as circle from memberships m join users u on u.id=m.user_id join circles c on c.id=m.circle_id where m.circle_id=$1",
      [circleId],
    );
    return r.rows as { id: string; email: string; notify: Record<string, boolean>; circle: string }[];
  }
  async nameOf(q: Q, userId: string) {
    return (await q.query("select name from users where id=$1", [userId])).rows[0]?.name as string;
  }

  // ---- money going out ----
  async insertOut(
    q: Q,
    o: { circleId: string; userId: string; amountMinor: number; reason: string; missedId: string | null },
  ) {
    const r = await q.query(
      "insert into money_out(circle_id,user_id,amount_minor,reason,missed_id) values ($1,$2,$3,$4,$5) returning id",
      [o.circleId, o.userId, o.amountMinor, o.reason, o.missedId],
    );
    return r.rows[0].id as string;
  }
  async findOut(q: Q, id: string) {
    return (await q.query(`${OUT} where o.id=$1`, [id])).rows[0] as MoneyOutRow | undefined;
  }
  /** Ready to send, or tried over an hour ago with no final answer. */
  async outReady(q: Q, maxAttempts: number) {
    const r = await q.query(
      `select o.id from money_out o where o.status<>'sent' and o.attempts<$1
         and (o.claimed_at is null or o.claimed_at<now()-interval '1 hour') order by o.created_at limit 200`,
      [maxAttempts],
    );
    return r.rows.map((x) => x.id as string);
  }
  async outGivenUp(q: Q, maxAttempts: number) {
    const r = await q.query("select id from money_out where status<>'sent' and attempts>=$1 limit 200", [maxAttempts]);
    return r.rows.map((x) => x.id as string);
  }
  async claimOut(q: Q, id: string) {
    const r = await q.query(
      `update money_out set status='sending',attempts=attempts+1,claimed_at=now()
       where id=$1 and status<>'sent' and (claimed_at is null or claimed_at<now()-interval '1 hour') returning id`,
      [id],
    );
    return (r.rowCount ?? 0) > 0;
  }
  async markOutSent(q: Q, id: string, code: string | null) {
    const r = await q.query(
      "update money_out set status='sent',sent_at=now(),transfer_code=coalesce($2,transfer_code) where id=$1 and status<>'sent'",
      [id, code],
    );
    return (r.rowCount ?? 0) > 0;
  }
  markOutRetry(q: Q, id: string) {
    return q.query("update money_out set status='queued' where id=$1 and status='sending'", [id]);
  }

  // ---- what the circle page shows ----
  async missedInCircle(q: Q, circleId: string) {
    const r = await q.query(
      `select x.id,x.cycle_id,y.number,x.user_id,u.name,cr.name as creditor_name,x.amount_minor,x.covered_minor,x.owed_minor,x.status,x.settled_how,x.created_at
       from missed_payments x join cycles y on y.id=x.cycle_id join users u on u.id=x.user_id join users cr on cr.id=x.creditor_id
       where x.circle_id=$1 order by y.number,u.name`,
      [circleId],
    );
    return r.rows;
  }
  async outForMember(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      "select id,amount_minor,reason,status,created_at,sent_at from money_out where circle_id=$1 and user_id=$2 order by created_at desc limit 50",
      [circleId, userId],
    );
    return r.rows;
  }
}
