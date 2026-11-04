create table contributions (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references cycles(id),
  user_id uuid not null references users(id),
  amount_minor bigint not null check (amount_minor > 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  reference text not null unique,
  idempotency_key text not null,
  authorization_url text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);
-- failed attempts may pile up, but only one can ever be paid, and one under way
create unique index contributions_one_paid on contributions(cycle_id, user_id) where status = 'paid';
create unique index contributions_one_pending on contributions(cycle_id, user_id) where status = 'pending';
create index contributions_user_idx on contributions(user_id, status);
create index contributions_cycle_idx on contributions(cycle_id, status);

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
