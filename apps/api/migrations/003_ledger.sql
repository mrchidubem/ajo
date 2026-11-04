create table ledger_accounts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('provider_clearing', 'circle_pool', 'payout_clearing', 'provider_fees')),
  circle_id uuid references circles(id),
  unique nulls not distinct (kind, circle_id),
  check ((kind = 'circle_pool') = (circle_id is not null))
);
insert into ledger_accounts(kind) values ('provider_clearing'), ('payout_clearing'), ('provider_fees');

create table ledger_transactions (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  reference text not null unique,
  memo text not null,
  created_at timestamptz not null default now()
);

create table ledger_entries (
  id bigint generated always as identity primary key,
  transaction_id uuid not null references ledger_transactions(id),
  account_id uuid not null references ledger_accounts(id),
  amount_minor bigint not null check (amount_minor <> 0)
);
create index ledger_entries_account_idx on ledger_entries(account_id);
create index ledger_entries_txn_idx on ledger_entries(transaction_id);

-- the database itself refuses an unbalanced transaction, at commit
create function ledger_check_balance() returns trigger language plpgsql as $$
declare total bigint; n int;
begin
  select coalesce(sum(amount_minor), 0), count(*) into total, n from ledger_entries where transaction_id = new.transaction_id;
  if total <> 0 or n < 2 then
    raise exception 'ledger transaction % does not balance (sum %, % entries)', new.transaction_id, total, n using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger ledger_balanced after insert on ledger_entries
  deferrable initially deferred for each row execute function ledger_check_balance();

-- append-only: a correction is a new transaction
create function append_only() returns trigger language plpgsql as $$
begin raise exception '% is append-only', tg_table_name using errcode = '23514'; end $$;
create trigger ledger_entries_ro before update or delete on ledger_entries for each row execute function append_only();
create trigger ledger_transactions_ro before update or delete on ledger_transactions for each row execute function append_only();
