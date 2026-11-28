import type { Q } from "../../kernel/db.js";

const CURRENT = "y.number=(select min(z.number) from cycles z where z.circle_id=y.circle_id and z.status<>'paid_out')";

export class MeRepository {
  /** What this person owes now: current cycles of running circles they haven't paid. */
  async owed(q: Q, userId: string) {
    const r = await q.query(
      `select c.id as circle_id,c.name,y.id as cycle_id,c.contribution_minor,y.due_on,u.name as recipient_name,y.recipient_id,
              (select count(*) from memberships x where x.circle_id=c.id)::int as members,
              (select count(*) from contributions p where p.cycle_id=y.id and p.status='paid')::int as paid
       from memberships m join circles c on c.id=m.circle_id and c.status='running'
       join cycles y on y.circle_id=c.id and y.status='open' and ${CURRENT}
       join users u on u.id=y.recipient_id
       where m.user_id=$1
         and not exists (select 1 from contributions p where p.cycle_id=y.id and p.user_id=$1 and p.status='paid')
         and not exists (select 1 from missed_payments x where x.cycle_id=y.id and x.user_id=$1)
       order by y.due_on`,
      [userId],
    );
    return r.rows;
  }

  /** Payments missed after the grace days and still owed, in any circle. */
  async debts(q: Q, userId: string) {
    const r = await q.query(
      `select c.id as circle_id,c.name,x.cycle_id,x.owed_minor,y.due_on,y.number,u.name as creditor_name
       from missed_payments x join circles c on c.id=x.circle_id join cycles y on y.id=x.cycle_id join users u on u.id=x.creditor_id
       where x.user_id=$1 and x.status='open' order by x.created_at`,
      [userId],
    );
    return r.rows;
  }

  async paidThisYear(q: Q, userId: string, yearStart: string) {
    const r = await q.query(
      `select coalesce(sum(p.amount_minor),0)::bigint as total,count(distinct y.circle_id)::int as circles
       from contributions p join cycles y on y.id=p.cycle_id
       where p.user_id=$1 and p.status='paid' and p.paid_at>=$2::date`,
      [userId, yearStart],
    );
    return r.rows[0] as { total: number; circles: number };
  }

  async nextPot(q: Q, userId: string) {
    const r = await q.query(
      `select c.id as circle_id,c.name,y.due_on,c.money_mode,c.contribution_minor*(select count(*) from memberships x where x.circle_id=c.id) as pot
       from cycles y join circles c on c.id=y.circle_id
       where y.recipient_id=$1 and y.status<>'paid_out' order by y.due_on limit 1`,
      [userId],
    );
    return r.rows[0] as
      | { circle_id: string; name: string; due_on: string; pot: number; money_mode: "online" | "cash" }
      | undefined;
  }

  async received(q: Q, userId: string) {
    const r = await q.query(
      `select coalesce(sum(y.net_minor),0)::bigint as total,
              count(*)::int as n
       from cycles y where y.recipient_id=$1 and y.status='paid_out'`,
      [userId],
    );
    return r.rows[0] as { total: number; n: number };
  }

  /** Running circles where you've had your pot and still have payments to make. */
  async afterPot(q: Q, userId: string) {
    const r = await q.query(
      `select c.id as circle_id,c.name,c.contribution_minor,
              c.contribution_minor*(select count(*) from cycles z where z.circle_id=c.id) as pot,
              (select count(*) from cycles z where z.circle_id=c.id and not exists
                (select 1 from contributions p where p.cycle_id=z.id and p.user_id=$1 and p.status='paid'))::int as left,
              (select min(z.due_on) from cycles z where z.circle_id=c.id and z.status<>'paid_out' and not exists
                (select 1 from contributions p where p.cycle_id=z.id and p.user_id=$1 and p.status='paid')) as next_due
       from cycles y join circles c on c.id=y.circle_id
       where y.recipient_id=$1 and y.status='paid_out' and c.status='running'
       order by y.paid_out_at desc`,
      [userId],
    );
    return (
      r.rows as {
        circle_id: string;
        name: string;
        contribution_minor: number;
        pot: string;
        left: number;
        next_due: string | null;
      }[]
    ).filter((x) => x.left > 0);
  }

  async upcoming(q: Q, userId: string) {
    const r = await q.query(
      `select y.number,y.due_on,y.recipient_id,u.name as recipient_name,c.id as circle_id,c.name,c.contribution_minor,m.autopay,
              (select count(*) from memberships x where x.circle_id=c.id)::int as members,
              exists (select 1 from contributions p where p.cycle_id=y.id and p.user_id=$1 and p.status='paid') as paid
       from memberships m join circles c on c.id=m.circle_id and c.status='running'
       join cycles y on y.circle_id=c.id and y.status<>'paid_out' join users u on u.id=y.recipient_id
       where m.user_id=$1 order by y.due_on,c.name`,
      [userId],
    );
    return r.rows;
  }

  async payments(q: Q, userId: string) {
    const r = await q.query(
      `select * from (
         select p.paid_at as at,'paid' as kind,c.name as circle,c.id as circle_id,y.number,p.amount_minor,p.reference,
                (p.paid_at at time zone 'Africa/Lagos')::date<=y.due_on as on_time
         from contributions p join cycles y on y.id=p.cycle_id join circles c on c.id=y.circle_id
         where p.user_id=$1 and p.status='paid'
         union all
         select y.paid_out_at,'received',c.name,c.id,y.number,coalesce(y.net_minor,0)::bigint,
                coalesce(y.transfer_code,y.id::text),true
         from cycles y join circles c on c.id=y.circle_id
         where y.recipient_id=$1 and y.status='paid_out'
       ) x order by at desc limit 200`,
      [userId],
    );
    return r.rows;
  }

  /** Everything that has happened in this person's circles, newest first. */
  async activity(q: Q, userId: string) {
    const r = await q.query(
      `with mine as (select circle_id from memberships where user_id=$1)
       select * from (
         select p.paid_at as at,'paid' as kind,u.name as who,c.id as circle_id,c.name as circle,y.number,p.amount_minor as amount
         from contributions p join cycles y on y.id=p.cycle_id join circles c on c.id=y.circle_id join users u on u.id=p.user_id
         where p.status='paid' and c.id in (select circle_id from mine)
         union all
         select y.paid_out_at,'received',u.name,c.id,c.name,y.number,coalesce(y.net_minor,0)::bigint
         from cycles y join circles c on c.id=y.circle_id join users u on u.id=y.recipient_id
         where y.status='paid_out' and c.id in (select circle_id from mine)
         union all
         select x.joined_at,'joined',u.name,c.id,c.name,0,0::bigint
         from memberships x join circles c on c.id=x.circle_id join users u on u.id=x.user_id
         where c.id in (select circle_id from mine) and x.user_id<>c.owner_id
         union all
         select l.at,'left',u.name,c.id,c.name,0,0::bigint
         from audit_log l join circles c on c.id::text=l.target join users u on u.id=l.actor_id
         where l.action='circle.left' and c.id in (select circle_id from mine)
         union all
         select p.created_at,'wall',u.name,c.id,c.name,0,0::bigint
         from circle_messages p join circles c on c.id=p.circle_id join users u on u.id=p.from_id
         where p.to_id is null and p.from_id<>$1 and c.id in (select circle_id from mine)
         union all
         select n.created_at,'nudge',u.name,c.id,c.name,y.number,c.contribution_minor
         from nudges n join cycles y on y.id=n.cycle_id join circles c on c.id=y.circle_id join users u on u.id=n.from_id
         where n.to_id=$1
         union all
         select n.created_at,'again',o.name,p.id,p.name,0,0::bigint
         from circles n join circles p on p.id=n.again_of join users o on o.id=n.owner_id
         where n.owner_id<>$1 and p.id in (select circle_id from mine)
       ) a order by at desc limit 60`,
      [userId],
    );
    return r.rows;
  }
  async activitySeenAt(q: Q, userId: string) {
    return (await q.query("select activity_seen_at from users where id=$1", [userId])).rows[0]?.activity_seen_at as
      | string
      | null;
  }
}
