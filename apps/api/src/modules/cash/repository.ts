import type { Q } from "../../kernel/db.js";

export type CashRow = {
  id: string;
  circle_id: string;
  cycle_id: string;
  kind: "contribution" | "pot" | "makeup";
  user_id: string;
  amount_minor: number;
  missed_id: string | null;
  recorded_by: string;
  status: "waiting" | "confirmed" | "denied";
};

export class CashRepository {
  async circleFor(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      `select c.id,c.name,c.owner_id,c.money_mode,c.status,c.contribution_minor,m.role from circles c
       join memberships m on m.circle_id=c.id and m.user_id=$2 where c.id=$1`,
      [circleId, userId],
    );
    return r.rows[0] as
      | {
          id: string;
          name: string;
          owner_id: string;
          money_mode: string;
          status: string;
          contribution_minor: number;
          role: string;
        }
      | undefined;
  }
  async people(q: Q, circleId: string) {
    const r = await q.query(
      "select u.id,u.name,u.email,u.notify,m.role from memberships m join users u on u.id=m.user_id where m.circle_id=$1",
      [circleId],
    );
    return r.rows as { id: string; name: string; email: string; notify: Record<string, boolean>; role: string }[];
  }
  async currentCycle(q: Q, circleId: string) {
    const r = await q.query(
      `select y.id,y.number,y.recipient_id,y.status from cycles y where y.circle_id=$1 and y.status<>'paid_out' order by y.number limit 1`,
      [circleId],
    );
    return r.rows[0] as { id: string; number: number; recipient_id: string; status: string } | undefined;
  }
  async cycle(q: Q, id: string) {
    const r = await q.query("select id,number,recipient_id,status,net_minor from cycles where id=$1", [id]);
    return r.rows[0] as { id: string; number: number; recipient_id: string; status: string; net_minor: number | null };
  }
  async oldestDebt(q: Q, circleId: string, userId: string) {
    const r = await q.query(
      "select id,cycle_id,owed_minor from missed_payments where circle_id=$1 and user_id=$2 and status='open' order by created_at limit 1",
      [circleId, userId],
    );
    return r.rows[0] as { id: string; cycle_id: string; owed_minor: number } | undefined;
  }
  async hasPaid(q: Q, cycleId: string, userId: string) {
    const r = await q.query("select 1 from contributions where cycle_id=$1 and user_id=$2 and status='paid'", [
      cycleId,
      userId,
    ]);
    return (r.rowCount ?? 0) > 0;
  }
  async allSettled(q: Q, cycleId: string) {
    const r = await q.query(
      `select not exists (select 1 from cycles y join memberships m on m.circle_id=y.circle_id where y.id=$1
         and not exists (select 1 from contributions p where p.cycle_id=y.id and p.user_id=m.user_id and p.status='paid')
         and not exists (select 1 from missed_payments x where x.cycle_id=y.id and x.user_id=m.user_id)) as done`,
      [cycleId],
    );
    return r.rows[0].done as boolean;
  }
  async potOf(q: Q, cycleId: string) {
    const r = await q.query(
      "select coalesce(sum(amount_minor),0)::bigint as pot from contributions where cycle_id=$1 and status='paid'",
      [cycleId],
    );
    return r.rows[0].pot as number;
  }
  /** Null when one is already waiting for an answer. */
  async insert(
    q: Q,
    c: {
      circleId: string;
      cycleId: string;
      kind: string;
      userId: string;
      amountMinor: number;
      missedId: string | null;
      recordedBy: string;
    },
  ) {
    const r = await q.query(
      `insert into cash_records(circle_id,cycle_id,kind,user_id,amount_minor,missed_id,recorded_by)
       values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning id`,
      [c.circleId, c.cycleId, c.kind, c.userId, c.amountMinor, c.missedId, c.recordedBy],
    );
    return (r.rows[0]?.id as string | undefined) ?? null;
  }
  async find(q: Q, id: string, lock = false) {
    const r = await q.query(`select * from cash_records where id=$1 ${lock ? "for update" : ""}`, [id]);
    return r.rows[0] as CashRow | undefined;
  }
  decide(q: Q, id: string, status: string, by: string) {
    return q.query("update cash_records set status=$2,confirmed_by=$3,decided_at=now() where id=$1", [id, status, by]);
  }
  async list(q: Q, circleId: string) {
    const r = await q.query(
      `select r.*,y.number,u.name as user_name,b.name as recorded_by_name from cash_records r join cycles y on y.id=r.cycle_id
       join users u on u.id=r.user_id join users b on b.id=r.recorded_by where r.circle_id=$1 order by r.created_at desc limit 200`,
      [circleId],
    );
    return r.rows;
  }
  async insertPaidContribution(q: Q, c: { id: string; cycleId: string; userId: string; amountMinor: number }) {
    const r = await q.query(
      `insert into contributions(cycle_id,user_id,amount_minor,status,reference,idempotency_key,channel,paid_at)
       values ($1,$2,$3,'paid',$4,$5,'cash',now()) returning id`,
      [c.cycleId, c.userId, c.amountMinor, `cash_${c.id}`, `cash-${c.id}`],
    );
    return r.rows[0].id as string;
  }
  async closePot(q: Q, cycleId: string, netMinor: number, deductedMinor: number) {
    const r = await q.query(
      `update cycles set status='paid_out',paid_out_at=now(),net_minor=$2,deducted_minor=$3,payout_attempt=1
       where id=$1 and status='open'`,
      [cycleId, netMinor, deductedMinor],
    );
    return (r.rowCount ?? 0) > 0;
  }
  finishIfDone(q: Q, circleId: string) {
    return q.query(
      "update circles set status='finished' where id=$1 and status='running' and not exists (select 1 from cycles where circle_id=$1 and status<>'paid_out')",
      [circleId],
    );
  }
  async payerName(q: Q, userId: string) {
    return (await q.query("select name from users where id=$1", [userId])).rows[0]?.name as string;
  }
}
