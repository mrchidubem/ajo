-- What the approved design adds beyond the Lead Map's model.
alter table users
  add column language text not null default 'en' check (language in ('en', 'pg')),
  add column notify jsonb not null default '{"reminders":true,"receipts":true,"payouts":true,"joins":true}',
  add column activity_seen_at timestamptz,
  -- bank numbers are encrypted at rest; only the last four stay readable
  add column bank_code text,
  add column account_enc text,
  add column account_last4 text,
  add column account_name text,
  add column recipient_code text,
  add column card_auth_enc text,
  add column card_label text,
  add column totp_enc text,
  add column totp_enabled_at timestamptz,
  add column recovery_hashes text[] not null default '{}';

alter table memberships add column autopay boolean not null default false;

create table password_resets (
  token_hash bytea primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table support_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  reference text,
  message text not null check (length(message) between 1 and 4000),
  created_at timestamptz not null default now()
);

-- the audit log is append-only, so "dealt with" lives beside it
create table review_resolutions (
  audit_id bigint primary key references audit_log(id),
  resolved_by uuid not null references users(id),
  note text,
  at timestamptz not null default now()
);

-- the member's choice at checkout: keep this card for autopay
alter table contributions add column save_card boolean not null default false;
