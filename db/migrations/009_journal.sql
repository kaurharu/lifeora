-- One private page a day. Words and pictures are encrypted by the server, and no rule lets anyone but the writer read a page.
create table journal_page (
  id uuid primary key, owner_id uuid not null references person on delete cascade, day date not null, sealed bytea not null, file_key text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (owner_id, day)
);
alter table journal_page enable row level security;
create policy mine on journal_page to lifeora_app using (owner_id = app.uid()) with check (owner_id = app.uid());
grant select, insert, update, delete on journal_page to lifeora_app;

-- Files that no row points to any more. The worker deletes them from the file store, also after an account is closed.
create table file_drop (key text primary key, at timestamptz not null default now());
alter table file_drop enable row level security;
create policy sweep on file_drop to lifeora_worker using (true);
grant select, delete on file_drop to lifeora_worker;
create function app.drop_file() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.file_key is not null and (tg_op = 'DELETE' or new.file_key is distinct from old.file_key) then
    insert into file_drop (key) values (old.file_key) on conflict do nothing;
  end if;
  return null;
end $$;
revoke execute on function app.drop_file from public;
create trigger drop_file after delete or update of file_key on journal_page for each row execute function app.drop_file();
create trigger drop_file after delete or update of file_key on receipt for each row execute function app.drop_file();

alter table person alter column modules set default '{plan,chores,journal}';
update person set modules = array_append(modules, 'journal') where not 'journal' = any(modules);
