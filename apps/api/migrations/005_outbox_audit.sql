create table outbox (
  id uuid primary key default gen_random_uuid(),
  type text not null,
  dedupe_key text not null unique,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  published_at timestamptz
);
create index outbox_unpublished on outbox(created_at) where published_at is null;

create table email_deliveries (
  outbox_id uuid primary key references outbox(id),
  status text not null default 'pending' check (status in ('pending', 'sent')),
  attempts int not null default 0,
  sent_at timestamptz
);

create table audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  target text not null,
  detail jsonb,
  at timestamptz not null default now()
);
create index audit_action_idx on audit_log(action, at desc);
create index audit_target_idx on audit_log(target, at desc);
create trigger audit_log_ro before update or delete on audit_log for each row execute function append_only();

create table reconcile_runs (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  problems jsonb not null default '[]'
);
