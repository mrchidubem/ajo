-- Quick unlock: a device the person chose to trust, unlocked with a PIN (and later a fingerprint or face).
-- Only the SHA-256 of the device's random key is stored, and only an argon2 hash of the PIN.
create table if not exists trusted_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash bytea not null unique,
  pin_hash text not null,
  user_agent text,
  -- the session this device opened last: "sign out everywhere else" keeps the device behind the session you keep
  session_hash bytea,
  failed_tries int not null default 0,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  -- a fingerprint or face (WebAuthn) added on this device
  credential_id bytea unique,
  public_key bytea,
  sign_count bigint not null default 0
);
