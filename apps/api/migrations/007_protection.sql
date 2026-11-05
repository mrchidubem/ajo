-- What happens when someone stops paying. Fixed for each circle when it starts.
alter table circles
  add column grace_days int not null default 3 check (grace_days between 0 and 14),
  add column holdback_pct int not null default 20 check (holdback_pct between 0 and 50),
  add column money_mode text not null default 'online' check (money_mode in ('online', 'cash'));

alter table ledger_accounts drop constraint ledger_accounts_kind_check;
alter table ledger_accounts add constraint ledger_accounts_kind_check check (kind in
  ('provider_clearing', 'circle_pool', 'payout_clearing', 'provider_fees', 'ajo_fees', 'circle_holdback', 'cash_in_hand'));
alter table ledger_accounts drop constraint ledger_accounts_check;
alter table ledger_accounts add constraint ledger_accounts_check check
  ((kind in ('circle_pool', 'circle_holdback', 'cash_in_hand')) = (circle_id is not null));
insert into ledger_accounts(kind) values ('ajo_fees');

-- frozen on the first claim, so a retry pays exactly the same money
alter table cycles
  add column net_minor bigint check (net_minor >= 0),
  add column holdback_minor bigint not null default 0 check (holdback_minor >= 0),
  add column deducted_minor bigint not null default 0 check (deducted_minor >= 0);

-- amount_minor goes to the pool; fee_minor is shown at payment and charged on top
alter table contributions
  add column fee_minor bigint not null default 0 check (fee_minor >= 0),
  add column channel text not null default 'provider' check (channel in ('provider', 'cash'));

create table missed_payments (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references circles(id) on delete cascade,
  cycle_id uuid not null references cycles(id) on delete cascade,
  user_id uuid not null references users(id),
  creditor_id uuid not null references users(id),
  amount_minor bigint not null check (amount_minor > 0),
  covered_minor bigint not null default 0 check (covered_minor >= 0),
  owed_minor bigint not null check (owed_minor >= 0),
  status text not null check (status in ('open', 'settled')),
  settled_how text check (settled_how in ('holdback', 'paid_late', 'from_pot', 'own_pot', 'holdback_end')),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  unique (cycle_id, user_id)
);
create index missed_open_idx on missed_payments(user_id) where status = 'open';
create index missed_circle_idx on missed_payments(circle_id, user_id);

create table holdbacks (
  circle_id uuid not null references circles(id) on delete cascade,
  user_id uuid not null references users(id),
  held_minor bigint not null default 0 check (held_minor >= 0),
  covered_minor bigint not null default 0 check (covered_minor >= 0),
  released_minor bigint not null default 0 check (released_minor >= 0),
  primary key (circle_id, user_id),
  check (covered_minor + released_minor <= held_minor)
);

-- Money leaving other than a pot: held-back money coming home, or a late payment passed to who was short.
-- The ledger moves when the row is created; the row's id is the transfer reference, so it can't be paid twice.
create table money_out (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references circles(id) on delete cascade,
  user_id uuid not null references users(id),
  amount_minor bigint not null check (amount_minor > 0),
  reason text not null check (reason in ('holdback_release', 'makeup')),
  missed_id uuid references missed_payments(id),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent')),
  attempts int not null default 0,
  transfer_code text,
  claimed_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index money_out_ready_idx on money_out(status, claimed_at) where status <> 'sent';

-- "I paid but it does not show": while one is open, the member can't be marked as missing that payment
create table disputes (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references circles(id) on delete cascade,
  cycle_id uuid not null references cycles(id) on delete cascade,
  user_id uuid not null references users(id),
  reference text,
  message text not null check (length(message) between 1 and 2000),
  proof bytea,
  proof_type text,
  status text not null default 'open' check (status in ('open', 'found', 'not_found')),
  answer_by timestamptz not null,
  resolved_by uuid references users(id),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index disputes_one_open on disputes(cycle_id, user_id) where status = 'open';
create table dispute_events (
  id bigint generated always as identity primary key,
  dispute_id uuid not null references disputes(id) on delete cascade,
  what text not null,
  at timestamptz not null default now()
);
