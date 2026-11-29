import type { Q } from "../../kernel/db.js";

/** Things a person has to look at. Each one stays on the list until it is resolved. */
export const REVIEW_ACTIONS = [
  "payout.failed",
  "payout.stopped_retrying",
  "payout.held_no_account",
  "payout.held_no_identity",
  "money_out.held_no_account",
  "money_out.stopped_retrying",
  "payout.unknown_reference",
  "payment.mismatch",
  "payment.duplicate_refund_due",
  "payment.unknown_reference",
  "autopay.failed",
  "support.reported",
];
export const REFUNDABLE_ACTIONS = ["payment.mismatch", "payment.duplicate_refund_due"];

export class AdminRepository {
  async totals(q: Q) {
    const r = await q.query(`select
        (select count(*) from circles)::int as circles,
        (select count(distinct user_id) from memberships)::int as members,
        (select coalesce(-sum(e.amount_minor),0)::bigint from ledger_entries e join ledger_accounts a on a.id=e.account_id where a.kind='circle_pool') as pools`);
    return r.rows[0] as { circles: number; members: number; pools: number };
  }
  async overdue(q: Q, today: string) {
    const r = await q.query(
      `select c.id,c.name,y.number,y.due_on,($1::date-y.due_on)::int as days_late,
              (select count(*) from memberships x where x.circle_id=c.id)::int as members,
              (select count(*) from contributions p where p.cycle_id=y.id and p.status='paid')::int as paid
       from cycles y join circles c on c.id=y.circle_id
       where y.status='open' and y.due_on<$1::date
         and y.number=(select min(z.number) from cycles z where z.circle_id=y.circle_id and z.status<>'paid_out')
       order by y.due_on limit 50`,
      [today],
    );
    return r.rows;
  }
  async reviewItems(q: Q) {
    const r = await q.query(
      `select a.id,a.at,a.action,a.target,a.detail from audit_log a
       left join review_resolutions x on x.audit_id=a.id
       where a.action=any($1) and x.audit_id is null order by a.at desc limit 100`,
      [REVIEW_ACTIONS],
    );
    return r.rows;
  }
  async reviewItem(q: Q, id: number) {
    const r = await q.query(
      `select a.id,a.action,a.target,a.detail,x.audit_id is not null as resolved from audit_log a
       left join review_resolutions x on x.audit_id=a.id where a.id=$1 and a.action=any($2)`,
      [id, REVIEW_ACTIONS],
    );
    return r.rows[0] as
      | { id: number; action: string; target: string; detail: Record<string, unknown> | null; resolved: boolean }
      | undefined;
  }
  /** False if someone got there first. */
  async resolve(q: Q, id: number, by: string, note: string | null) {
    const r = await q.query(
      "insert into review_resolutions(audit_id,resolved_by,note) values ($1,$2,$3) on conflict do nothing",
      [id, by, note],
    );
    return (r.rowCount ?? 0) > 0;
  }
  unresolve(q: Q, id: number) {
    return q.query("delete from review_resolutions where audit_id=$1", [id]);
  }
  async auditTail(q: Q) {
    const r = await q.query(
      `select a.id,a.at,u.email as actor,a.action,a.target,a.detail from audit_log a left join users u on u.id=a.actor_id
       order by a.id desc limit 500`,
    );
    return r.rows;
  }
}
