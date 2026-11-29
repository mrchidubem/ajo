-- no-transaction
-- Built without blocking writes: a circle's files, newest first.
create index concurrently if not exists chat_files_circle_idx on chat_files(circle_id, created_at);
