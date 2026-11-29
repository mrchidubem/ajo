-- Files in chat: a photo or a PDF, uploaded by a member of the circle and then attached to one post or message.
create table chat_files (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references circles(id) on delete cascade,
  user_id uuid not null references users(id),
  name text not null check (length(name) between 1 and 120),
  type text not null check (type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size int not null check (size between 1 and 2097152),
  bytes bytea not null,
  created_at timestamptz not null default now()
);
alter table circle_messages add column file_id uuid references chat_files(id);
-- a message can be only a file
alter table circle_messages drop constraint circle_messages_body_check;
alter table circle_messages add constraint circle_messages_body_check
  check (length(body) <= 1000 and (length(body) >= 1 or file_id is not null));
