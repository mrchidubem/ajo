import type { Q } from "../../kernel/db.js";

export class WebhookRepository {
  /** Null when this event has been seen before: Paystack retries, and a retry must change nothing. */
  async insert(q: Q, eventId: string, type: string, payload: unknown) {
    const r = await q.query(
      "insert into webhook_events(provider,event_id,type,payload) values ('paystack',$1,$2,$3) on conflict (provider,event_id) do nothing returning id",
      [eventId, type, JSON.stringify(payload)],
    );
    return (r.rows[0]?.id as string | undefined) ?? null;
  }
  async find(q: Q, id: string) {
    const r = await q.query("select id,type,payload,processed_at from webhook_events where id=$1", [id]);
    return r.rows[0] as
      | { id: string; type: string; payload: { data?: Record<string, unknown> }; processed_at: string | null }
      | undefined;
  }
  markProcessed(q: Q, id: string) {
    return q.query("update webhook_events set processed_at=now() where id=$1 and processed_at is null", [id]);
  }
  /** Stored but never processed: the queue may have been down when it arrived. */
  async unprocessed(q: Q) {
    const r = await q.query(
      "select id from webhook_events where processed_at is null and received_at<now()-interval '5 minutes' limit 200",
    );
    return r.rows.map((x) => x.id as string);
  }
}
