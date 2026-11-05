alter table users drop constraint users_language_check;
alter table users add constraint users_language_check check (language in ('en', 'pg', 'yo', 'ig', 'ha'));
alter table users
  add column photo bytea,
  add column photo_type text,
  add column phone text,
  add column phone_verified_at timestamptz,
  add column text_channel text not null default 'off' check (text_channel in ('off', 'sms', 'whatsapp')),
  add column identity_status text not null default 'none' check (identity_status in ('none', 'pending', 'verified', 'failed')),
  add column identity_checked_at timestamptz,
  add column customer_code text,
  add column deleted_at timestamptz;

alter table memberships
  add column role text not null default 'member' check (role in ('member', 'co_owner')),
  add column share_record boolean not null default false;

create table circle_messages (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references circles(id) on delete cascade,
  from_id uuid not null references users(id),
  to_id uuid not null references users(id),
  body text not null check (length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index circle_messages_idx on circle_messages(circle_id, created_at);

-- a saved card or a bank mandate being set up: proved by Paystack before it replaces the old one
create table payment_method_changes (
  reference text primary key,
  user_id uuid not null references users(id),
  kind text not null check (kind in ('card', 'direct_debit')),
  status text not null default 'pending' check (status in ('pending', 'done', 'failed')),
  created_at timestamptz not null default now()
);

create table turn_swaps (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references circles(id) on delete cascade,
  from_id uuid not null references users(id),
  to_id uuid not null references users(id),
  reason text check (length(reason) <= 300),
  status text not null default 'asked' check (status in ('asked', 'agreed', 'declined', 'cancelled', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check (from_id <> to_id)
);
create unique index turn_swaps_one_open on turn_swaps(circle_id, from_id) where status = 'asked';

create table circle_votes (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references circles(id) on delete cascade,
  kind text not null check (kind in ('emergency_turn', 'replace_owner')),
  subject_id uuid not null references users(id),
  asked_by uuid not null references users(id),
  reason text not null check (length(reason) between 1 and 300),
  status text not null default 'open' check (status in ('open', 'passed', 'failed', 'expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index circle_votes_one_open on circle_votes(circle_id) where status = 'open';
create table vote_ballots (
  vote_id uuid not null references circle_votes(id) on delete cascade,
  user_id uuid not null references users(id),
  yes boolean not null,
  at timestamptz not null default now(),
  primary key (vote_id, user_id)
);

create table owner_handovers (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references circles(id) on delete cascade,
  to_id uuid not null references users(id),
  status text not null default 'offered' check (status in ('offered', 'accepted', 'cancelled')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index owner_handovers_one on owner_handovers(circle_id) where status = 'offered';

-- a person's record, shared only by their own link, for as long as they choose
create table record_shares (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  views int not null default 0,
  created_at timestamptz not null default now()
);

-- cash: nothing counts until the other person agrees it happened
create table cash_records (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references circles(id) on delete cascade,
  cycle_id uuid not null references cycles(id) on delete cascade,
  kind text not null check (kind in ('contribution', 'pot', 'makeup')),
  user_id uuid not null references users(id),
  amount_minor bigint not null check (amount_minor > 0),
  missed_id uuid references missed_payments(id),
  recorded_by uuid not null references users(id),
  confirmed_by uuid references users(id),
  status text not null default 'waiting' check (status in ('waiting', 'confirmed', 'denied')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index cash_one_waiting on cash_records(cycle_id, user_id, kind) where status = 'waiting';

create table goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  target_minor bigint not null check (target_minor > 0),
  by_date date not null,
  created_at timestamptz not null default now()
);
create index goals_user_idx on goals(user_id);
