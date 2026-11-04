create table circles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users(id),
  name text not null check (length(name) between 1 and 80),
  contribution_minor bigint not null check (contribution_minor > 0),
  frequency text not null check (frequency in ('weekly', 'monthly')),
  max_members int not null check (max_members between 2 and 50),
  starts_on date not null,
  status text not null default 'forming' check (status in ('forming', 'running', 'finished')),
  created_at timestamptz not null default now()
);

create table memberships (
  circle_id uuid not null references circles(id) on delete cascade,
  user_id uuid not null references users(id),
  payout_position int not null check (payout_position > 0),
  joined_at timestamptz not null default now(),
  primary key (circle_id, user_id),
  -- deferrable so the owner can swap two positions in one transaction
  constraint memberships_position_uq unique (circle_id, payout_position) deferrable initially deferred
);
create index memberships_user_idx on memberships(user_id);

create table cycles (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references circles(id) on delete cascade,
  number int not null check (number > 0),
  due_on date not null,
  recipient_id uuid not null references users(id),
  status text not null default 'open' check (status in ('open', 'paying', 'paid_out')),
  payout_attempt int not null default 0,
  claimed_at timestamptz,
  transfer_code text,
  paid_out_at timestamptz,
  unique (circle_id, number)
);
create index cycles_status_idx on cycles(status, due_on);
