-- Each line of a circle's book is locked to the line before it. Change any line and every later hash stops matching.
create table book_seals (
  circle_id uuid not null references circles(id) on delete cascade,
  seq int not null check (seq > 0),
  transaction_id uuid not null unique references ledger_transactions(id),
  prev_hash text not null,
  hash text not null,
  canon text not null,
  primary key (circle_id, seq)
);
create trigger book_seals_ro before update or delete on book_seals for each row execute function append_only();
