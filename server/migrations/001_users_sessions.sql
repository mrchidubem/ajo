create table users (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  email text not null unique check (email = lower(email)),
  password_hash text not null,
  verified_at timestamptz not null default now(),
  bank_code text,
  account_number text,
  recipient_code text,
  created_at timestamptz not null default now()
);
create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index sessions_user_idx on sessions(user_id);
