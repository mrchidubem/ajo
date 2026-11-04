create table contributions (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references cycles(id),
  user_id uuid not null references users(id),
  amount_minor bigint not null check (amount_minor > 0),
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  reference text not null unique,
  idempotency_key text not null,
  authorization_url text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);
-- a member can have one payment under way and one paid, per cycle
create unique index contributions_one_paid on contributions(cycle_id, user_id) where status = 'paid';
create unique index contributions_one_pending on contributions(cycle_id, user_id) where status = 'pending';
create table webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  type text not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, event_id)
);
create index webhook_events_unprocessed on webhook_events(received_at) where processed_at is null;
create table outbox (
  id uuid primary key default gen_random_uuid(),
  type text not null,
  dedupe_key text not null unique,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  sent_at timestamptz
);
create index outbox_unpublished on outbox(created_at) where published_at is null;
create table audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  target text not null,
  detail jsonb,
  at timestamptz not null default now()
);
create trigger audit_log_ro before update or delete on audit_log for each row execute function ledger_immutable();
