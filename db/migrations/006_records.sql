-- Care, children, people and growth. Details are encrypted by the server ("sealed"), so the database only knows who, what kind and when.
create table child (id uuid primary key, owner_id uuid not null references person on delete cascade, sealed bytea not null, created_at timestamptz not null default now(), deleted_at timestamptz);
create table child_access (child_id uuid not null references child on delete cascade, person_id uuid not null references person on delete cascade, primary key (child_id, person_id));
create table record (
  id uuid primary key, owner_id uuid not null references person on delete cascade, child_id uuid references child on delete cascade,
  kind text not null, day date not null, at timestamptz, added_by uuid references person on delete set null, sealed bytea not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz
);
create index on record (owner_id, kind, day desc); create index on record (child_id, day desc) where child_id is not null;
create table record_share (                               -- one item, or a whole kind, shown to one chosen person
  id uuid primary key, owner_id uuid not null references person on delete cascade, person_id uuid not null references person on delete cascade,
  kind text, record_id uuid references record on delete cascade, created_at timestamptz not null default now(), check (num_nonnulls(kind, record_id) = 1), check (owner_id <> person_id)
);
create index on record_share (person_id);

create function app.owns_child(c uuid) returns boolean language sql stable security definer set search_path = public as $$ select exists (select 1 from child where id = c and owner_id = app.uid()) $$;
create function app.cares_for(c uuid) returns boolean language sql stable security definer set search_path = public as
$$ select app.owns_child(c) or exists (select 1 from child_access where child_id = c and person_id = app.uid()) $$;
create function app.shown_to_me(o uuid, k text, r uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from record_share where owner_id = o and person_id = app.uid() and (kind = k or record_id = r)) $$;

alter table child enable row level security; alter table child_access enable row level security; alter table record enable row level security; alter table record_share enable row level security;
create policy see on child for select to lifeora_app using (owner_id = app.uid() or app.cares_for(id));
create policy add on child for insert to lifeora_app with check (owner_id = app.uid());
create policy change on child for update to lifeora_app using (owner_id = app.uid()) with check (owner_id = app.uid());
create policy see on child_access for select to lifeora_app using (person_id = app.uid() or app.owns_child(child_id));
create policy add on child_access for insert to lifeora_app with check (app.owns_child(child_id) and app.shares_home(person_id));
create policy remove on child_access for delete to lifeora_app using (person_id = app.uid() or app.owns_child(child_id));
create policy see on record for select to lifeora_app using (owner_id = app.uid() or (child_id is not null and app.cares_for(child_id)) or app.shown_to_me(owner_id, kind, id));
create policy add on record for insert to lifeora_app with check (owner_id = app.uid() and added_by = app.uid() and (child_id is null or app.cares_for(child_id)));
create policy change on record for update to lifeora_app using (owner_id = app.uid() or (child_id is not null and app.owns_child(child_id)))
  with check (owner_id = app.uid() or (child_id is not null and app.owns_child(child_id)));
create policy see on record_share for select to lifeora_app using (app.uid() in (owner_id, person_id));
create policy add on record_share for insert to lifeora_app with check (owner_id = app.uid() and app.shares_home(person_id) and (record_id is null or exists (select 1 from record r where r.id = record_id and r.owner_id = app.uid())));
create policy remove on record_share for delete to lifeora_app using (app.uid() in (owner_id, person_id));
grant select, insert, update on child, record to lifeora_app;
grant delete on record to lifeora_app; create policy remove on record for delete to lifeora_app using (owner_id = app.uid());
grant select, insert, delete on child_access, record_share to lifeora_app;
create policy deliver on record for select to lifeora_worker using (true); create policy deliver on child_access for select to lifeora_worker using (true); create policy deliver on child for select to lifeora_worker using (true);
grant select on record, child_access, child to lifeora_worker;
revoke execute on function app.owns_child, app.cares_for, app.shown_to_me from public;
grant execute on function app.owns_child, app.cares_for, app.shown_to_me to lifeora_app;

create or replace function app.purge_closed() returns void language plpgsql security definer set search_path = public as $$
declare t text;
begin
  delete from person where closed_at < now() - interval '7 days';
  foreach t in array array['task', 'recipe', 'meal', 'pantry_item', 'shopping_list', 'list_item', 'purchase', 'expense', 'budget', 'bill', 'receipt', 'record', 'child'] loop
    execute format('delete from %I where deleted_at < now() - interval ''30 days''', t);
  end loop;
end $$;
