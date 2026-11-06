-- no-transaction
create index concurrently if not exists push_subscriptions_user_idx on push_subscriptions(user_id);
