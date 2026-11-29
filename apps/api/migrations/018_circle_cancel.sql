-- A circle that never started can be cancelled: by its owner, or by Ajo 30 days after its start date passed.
-- Nothing is ever paid before a start, so no money is involved. The circle stays in the record as cancelled.
alter table circles drop constraint circles_status_check;
alter table circles add constraint circles_status_check
  check (status in ('forming', 'running', 'finished', 'cancelled'));
alter table circles add column cancelled_at timestamptz;
alter table circles add column cancel_reason text check (cancel_reason in ('owner', 'expired'));
