-- A person can now live without a password: a code by email, or Google.
alter table users alter column password_hash drop not null;
alter table users add column google_sub text unique;

-- Each browser or phone that asked to be told. The endpoint is the address the phone's push service gave it.
create table push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- The circle's wall: a message to nobody in particular is a message to everyone.
alter table circle_messages alter column to_id drop not null;

-- A polite reminder from one member to another: once per person, per cycle.
create table nudges (
  cycle_id uuid not null references cycles(id) on delete cascade,
  from_id uuid not null references users(id),
  to_id uuid not null references users(id),
  created_at timestamptz not null default now(),
  primary key (cycle_id, from_id, to_id),
  check (from_id <> to_id)
);

-- Who decides the order: the owner, or each member picking an open turn before the start.
alter table circles add column turn_mode text not null default 'owner' check (turn_mode in ('owner', 'choose'));
-- The same group running again: this round came from that one.
alter table circles add column again_of uuid references circles(id);
