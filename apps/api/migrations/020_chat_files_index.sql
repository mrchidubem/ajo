-- no-transaction
-- Built without blocking writes: a file goes with one message only.
create unique index concurrently if not exists circle_messages_file_idx on circle_messages(file_id) where file_id is not null;
