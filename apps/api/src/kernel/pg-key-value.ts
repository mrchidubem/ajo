import type { Db } from "./db.js";
import type { KeyValue } from "./ports.js";

/** Short-lived codes and counters in Postgres, for the Workers door, where there is no Redis. */
export class PgKeyValue implements KeyValue {
  constructor(private readonly db: Db) {}
  async get(key: string) {
    const r = await this.db.query("select value from kv_store where key=$1 and expires_at>now()", [key]);
    return (r.rows[0]?.value as string | undefined) ?? null;
  }
  async set(key: string, value: string, ttlSeconds: number) {
    await this.db.query(
      `insert into kv_store(key,value,expires_at) values ($1,$2,now()+make_interval(secs=>$3))
       on conflict (key) do update set value=excluded.value,expires_at=excluded.expires_at`,
      [key, value, ttlSeconds],
    );
  }
  async del(key: string) {
    await this.db.query("delete from kv_store where key=$1", [key]);
  }
  /** One statement, so two requests at once can't count as one. An expired counter starts again. */
  async hit(key: string, windowSeconds: number) {
    const r = await this.db.query(
      `insert into kv_store(key,value,expires_at) values ($1,'1',now()+make_interval(secs=>$2))
       on conflict (key) do update set
         value=case when kv_store.expires_at>now() then (kv_store.value::int+1)::text else '1' end,
         expires_at=case when kv_store.expires_at>now() then kv_store.expires_at else excluded.expires_at end
       returning value`,
      [key, windowSeconds],
    );
    return Number(r.rows[0].value);
  }
  async ttl(key: string) {
    const r = await this.db.query(
      "select ceil(extract(epoch from expires_at-now()))::int as s from kv_store where key=$1 and expires_at>now()",
      [key],
    );
    return (r.rows[0]?.s as number | undefined) ?? -2;
  }
  /** Scheduled: nothing reads an expired row, so this only keeps the table small. */
  async purge() {
    await this.db.query("delete from kv_store where expires_at<now()");
  }
}
