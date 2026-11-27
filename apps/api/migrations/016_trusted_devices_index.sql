-- no-transaction
create index concurrently if not exists trusted_devices_user_idx on trusted_devices(user_id) where revoked_at is null;
