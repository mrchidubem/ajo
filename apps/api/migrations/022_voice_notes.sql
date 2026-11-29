-- Voice notes go in chat like photos and PDFs.
alter table chat_files drop constraint chat_files_type_check;
alter table chat_files add constraint chat_files_type_check
  check (type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'audio/webm', 'audio/mp4', 'audio/ogg'));
