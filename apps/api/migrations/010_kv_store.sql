-- Short-lived codes and rate counters, for the Workers door, where there is no Redis.
create table kv_store (
  key text primary key,
  value text not null,
  expires_at timestamptz not null
);
