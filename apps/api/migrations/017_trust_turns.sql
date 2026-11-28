-- Early turns need trust. When the owner turns this on, a turn in the first half of the circle goes only to
-- someone whose identity is checked and who pays by autopay (a saved card or a bank mandate).
-- Circles made before this keep their rules: the default is off.
alter table circles add column early_turn_check boolean not null default false;

-- Showing your payment record to the circle is its own yes. Agreeing that the order may use your record
-- (share_record) promised that only the order shows, so it never turns this on.
alter table memberships add column show_record boolean not null default false;
