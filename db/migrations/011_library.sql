-- The shared library: recipes and workouts first written by the AI, kept so that everyone can use them again without it.
alter table recipe add column ai boolean not null default false;
-- What the AI just wrote for one person. It is kept only if they choose it, and nobody can change it in between.
create table idea_draft (
  id uuid primary key, person_id uuid not null references person on delete cascade, kind text not null check (kind in ('recipe', 'workout')), data jsonb not null, created_at timestamptz not null default now()
);
create index on idea_draft (person_id);
alter table idea_draft enable row level security;
create policy mine on idea_draft to lifeora_app using (person_id = app.uid()) with check (person_id = app.uid());
grant select, insert, delete on idea_draft to lifeora_app;
-- General workouts. Holds no person.
create table workout_idea (id uuid primary key, key text not null, sore text[] not null default '{}', data jsonb not null, created_at timestamptz not null default now(), deleted_at timestamptz);
create index on workout_idea (key);
alter table workout_idea enable row level security;
create policy see on workout_idea for select to lifeora_app using (deleted_at is null);
grant select on workout_idea to lifeora_app;
-- Keeps a draft: for everyone if the person agrees to share it, or only for them. A second call changes nothing.
create function app.choose_idea(draft uuid, share boolean) returns boolean language plpgsql security definer set search_path = public as $$
declare d idea_draft; r jsonb; begin
  select * into d from idea_draft where id = draft and person_id = app.uid();
  if not found then return exists (select 1 from recipe where id = draft and (owner_id is null or owner_id = app.uid())) or exists (select 1 from workout_idea where id = draft); end if;
  r := d.data;
  if d.kind = 'recipe' then
    insert into recipe (id, owner_id, title, title_hi, diet, meals, minutes, servings, ingredients, steps, steps_hi, ai)
      values (d.id, case when share and not exists (select 1 from recipe where owner_id is null and lower(title) = lower(r ->> 'title') and deleted_at is null) then null else app.uid() end,
        r ->> 'title', r ->> 'titleHi', r ->> 'diet', array(select jsonb_array_elements_text(r -> 'meals')), (r ->> 'minutes')::int, (r ->> 'servings')::numeric, r -> 'ingredients',
        array(select jsonb_array_elements_text(r -> 'steps')), array(select jsonb_array_elements_text(r -> 'stepsHi')), true) on conflict (id) do nothing;
  elsif share then
    insert into workout_idea (id, key, sore, data) values (d.id, r ->> 'key', array(select jsonb_array_elements_text(r -> 'sore')), r -> 'plan') on conflict (id) do nothing;
  end if;
  delete from idea_draft where id = draft; return true;
end $$;
-- Two different people can take a wrong or unsafe recipe out of the library.
create table recipe_report (recipe_id uuid not null references recipe on delete cascade, person_id uuid not null references person on delete cascade, created_at timestamptz not null default now(), primary key (recipe_id, person_id));
alter table recipe_report enable row level security;
create policy mine on recipe_report to lifeora_app using (person_id = app.uid()) with check (person_id = app.uid());
grant select, insert on recipe_report to lifeora_app;
create function app.report_recipe(target uuid) returns void language plpgsql security definer set search_path = public as $$ begin
  if not exists (select 1 from recipe where id = target and ai and owner_id is null) then return; end if;
  insert into recipe_report (recipe_id, person_id) values (target, app.uid()) on conflict do nothing;
  if (select count(*) from recipe_report where recipe_id = target) >= 2 then update recipe set deleted_at = now() where id = target; end if;
end $$;
revoke execute on function app.choose_idea, app.report_recipe from public; grant execute on function app.choose_idea, app.report_recipe to lifeora_app;
create or replace function app.sweep_assistant() returns void language sql security definer set search_path = public as $$
  delete from assistant_turn t where (select max(created_at) from assistant_turn n where n.person_id = t.person_id) < now() - interval '24 hours';
  delete from assistant_action where turn_id is null and created_at < now() - interval '24 hours';
  delete from idea_draft where created_at < now() - interval '24 hours';
  delete from assistant_use where day < current_date - 40; $$;
-- How much AI each person may use. The owner of this Lifeora sets it for everyone, and may set it for one person.
create table app_setting (key text primary key, value jsonb not null);
create table person_limit (person_id uuid primary key references person on delete cascade, limits jsonb not null);
alter table app_setting enable row level security; alter table person_limit enable row level security;   -- no policy: only the functions below can reach them
create function app.my_limits() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('everyone', coalesce((select value from app_setting where key = 'limits'), '{}'), 'mine', coalesce((select limits from person_limit where person_id = app.uid()), '{}'), 'owner', coalesce((select value from app_setting where key = 'owner'), '{}')) $$;
create function app.is_owner(contact text) returns boolean language sql stable security definer set search_path = public as $$
  select contact <> '' and exists (select 1 from person where id = app.uid() and closed_at is null and (lower(email) = lower(contact) or phone = contact)) $$;
-- Names and how much was used. Never what anyone wrote.
create function app.owner_people(contact text) returns table (id uuid, name text, reach text, messages int, limits jsonb) language plpgsql stable security definer set search_path = public as $$ begin
  if not app.is_owner(contact) then raise exception 'not the owner' using errcode = '42501'; end if;
  return query select p.id, p.name, case when p.email is not null then left(p.email, 2) || '…@' || split_part(p.email, '@', 2) else '…' || right(p.phone, 3) end,
    coalesce((select sum(u.messages)::int from assistant_use u where u.person_id = p.id and u.day > current_date - 30), 0), coalesce(l.limits, '{}')
    from person p left join person_limit l on l.person_id = p.id where p.closed_at is null and p.setup_done_at is not null order by p.created_at limit 500; end $$;
create function app.owner_save(contact text, target uuid, what text, v jsonb) returns void language plpgsql security definer set search_path = public as $$ begin
  if not app.is_owner(contact) then raise exception 'not the owner' using errcode = '42501'; end if;
  if target is null then insert into app_setting (key, value) values (what, v) on conflict (key) do update set value = v;
  elsif v = '{}' then delete from person_limit where person_id = target;
  else insert into person_limit (person_id, limits) values (target, v) on conflict (person_id) do update set limits = v; end if; end $$;
revoke execute on function app.my_limits, app.is_owner, app.owner_people, app.owner_save from public; grant execute on function app.my_limits, app.is_owner, app.owner_people, app.owner_save to lifeora_app;
