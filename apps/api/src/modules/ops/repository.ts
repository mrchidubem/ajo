import type { Q } from "../../kernel/db.js";

export class OpsRepository {
  ping(q: Q) {
    return q.query("select 1");
  }
  /** What someone on call needs at a glance. Counts only: no names, no amounts. */
  async gauges(q: Q) {
    const r = await q.query(`select
      (select count(*) from outbox where published_at is null)::int as outbox_waiting,
      (select coalesce(extract(epoch from now()-min(created_at)),0) from outbox where published_at is null)::int as outbox_oldest_seconds,
      (select count(*) from webhook_events where processed_at is null)::int as webhooks_waiting,
      (select count(*) from cycles where status='paying' and claimed_at<now()-interval '10 minutes')::int as payouts_stuck,
      (select count(*) from money_out where status<>'sent')::int as money_out_waiting,
      (select count(*) from disputes where status='open')::int as disputes_open,
      (select count(*) from disputes where status='open' and answer_by<now())::int as disputes_overdue,
      (select count(*) from missed_payments where status='open')::int as debts_open,
      (select coalesce(extract(epoch from now()-max(at)),-1) from reconcile_runs)::int as books_checked_seconds_ago`);
    return r.rows[0] as Record<string, number>;
  }
}
