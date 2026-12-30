-- Groups, their chat, split choices, and each person's private Lifeora score.
alter table household add column kind text not null default 'home' check (kind in ('home', 'group'));
alter table household add column split jsonb not null default '{"on": false, "asked": false, "for": [], "shares": null}';
alter table expense add column bill_id uuid references bill on delete set null, add column bill_due_on date, add unique (bill_id, bill_due_on);

create table chat_message (
  id uuid primary key, household_id uuid not null references household on delete cascade, author_id uuid references person on delete set null,
  body text not null default '' check (length(body) <= 2000), card jsonb, created_at timestamptz not null default now(), deleted_at timestamptz, check (body <> '' or card is not null or deleted_at is not null)
);
create index on chat_message (household_id, created_at desc);
create table chat_state (household_id uuid not null references household on delete cascade, person_id uuid not null references person on delete cascade, read_at timestamptz not null default 'epoch', muted boolean not null default false, primary key (household_id, person_id));
alter table chat_message enable row level security; alter table chat_state enable row level security;
create policy see on chat_message for select to lifeora_app using (app.is_member(household_id));
create policy add on chat_message for insert to lifeora_app with check (author_id = app.uid() and app.is_member(household_id));
create policy change on chat_message for update to lifeora_app using (author_id = app.uid() or app.manages(household_id)) with check (app.is_member(household_id) and deleted_at is not null and body = '' and card is null);
create policy own on chat_state for all to lifeora_app using (person_id = app.uid()) with check (person_id = app.uid() and app.is_member(household_id));
grant select, insert, update on chat_message, chat_state to lifeora_app;

-- One alert for each batch of unread messages. It names the group and the sender, never the message.
create function app.tell_chat(h uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_member(h) then raise exception 'forbidden'; end if;
  insert into alert (person_id, type, title, body, link, dedupe_key, fire_at, planned_for, timed)
  select m.person_id, 'chat', (select name from person where id = app.uid()) || ' · ' || (select name from household where id = h), 'chat_new', '/groups/' || h || '/chat',
         'chat:' || h || ':' || extract(epoch from coalesce(s.read_at, 'epoch'))::text, now(), now(), true
  from membership m left join chat_state s on s.household_id = h and s.person_id = m.person_id
  where m.household_id = h and m.person_id <> app.uid() and not coalesce(s.muted, false)
  on conflict (person_id, dedupe_key) do nothing;
end $$;
revoke execute on function app.tell_chat from public; grant execute on function app.tell_chat to lifeora_app;

create table point (                                      -- +1 for something finished on its day, -1 for something missed
  person_id uuid not null references person on delete cascade, key text not null, amount int not null check (amount in (1, -1)), title text not null default '', at timestamptz not null default now(), primary key (person_id, key)
);
create index on point (person_id, at);
alter table point enable row level security;
create policy own on point for all to lifeora_app using (person_id = app.uid()) with check (person_id = app.uid());
grant select, insert, delete on point to lifeora_app;
create policy deliver on point for insert to lifeora_worker with check (true); create policy deliver_see on point for select to lifeora_worker using (true);
grant select, insert on point to lifeora_worker;
grant select (wake_at, created_at) on person to lifeora_worker;
