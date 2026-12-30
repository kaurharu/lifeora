-- Reminders and their queue. The worker role may read across people, but only what delivery needs.
create table reminder (
  id uuid primary key,
  person_id uuid not null references person on delete cascade,
  task_id uuid references task on delete cascade,
  chore_id uuid references chore on delete cascade,
  type text not null default 'tasks' check (type in ('tasks', 'chores', 'bills', 'groceries', 'wellness', 'pregnancy', 'children', 'people', 'summary')),
  minutes_before int not null default 0 check (minutes_before between 0 and 43200),
  style text not null default 'notification' check (style in ('notification', 'alarm')),
  critical boolean not null default false,
  created_at timestamptz not null default now(),
  check (num_nonnulls(task_id, chore_id) = 1)
);
create index on reminder (task_id);

create table alert (                    -- the queue and the 30-day in-app list are the same rows
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references person on delete cascade,
  reminder_id uuid references reminder on delete cascade,
  type text not null,
  title text not null,
  body text not null default '',
  link text not null default '',
  dedupe_key text not null,
  fire_at timestamptz not null,
  planned_for timestamptz not null,     -- the first time, kept when an alert is held or snoozed
  timed boolean not null default true,  -- false: may be grouped with others
  critical boolean not null default false,
  sensitive boolean not null default false,
  style text not null default 'notification',
  state text not null default 'waiting' check (state in ('waiting', 'sent', 'missed', 'off', 'done')),
  attempts int not null default 0,
  sent_at timestamptz,
  read_at timestamptz,
  unique (person_id, dedupe_key)
);
create index on alert (fire_at) where state = 'waiting';
create index on alert (person_id, planned_for desc);

alter table reminder enable row level security;
alter table alert enable row level security;
create policy own on reminder for all to lifeora_app using (person_id = app.uid()) with check (person_id = app.uid());
create policy own on alert for all to lifeora_app using (person_id = app.uid()) with check (person_id = app.uid());
grant select, insert, update, delete on reminder, alert to lifeora_app;

-- Telling another member of the same household something, for example that a chore was assigned.
create function app.tell(p uuid, kind text, t text, b text, l text, k text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (p = app.uid() or app.shares_home(p)) then raise exception 'forbidden'; end if;
  insert into alert (person_id, type, title, body, link, dedupe_key, fire_at, planned_for, timed)
  values (p, kind, t, b, l, k, now(), now(), true) on conflict (person_id, dedupe_key) do nothing;
end $$;

create policy deliver on alert for all to lifeora_worker using (true) with check (true);
create policy deliver on person for select to lifeora_worker using (true);
create policy deliver on person_session for select to lifeora_worker using (true);
create policy deliver on reminder for select to lifeora_worker using (true);
create policy deliver on task for select to lifeora_worker using (true);
create policy deliver on task_done for select to lifeora_worker using (true);
create policy deliver on chore for select to lifeora_worker using (true);
create policy deliver on chore_job for all to lifeora_worker using (true) with check (true);
create policy deliver on membership for select to lifeora_worker using (true);
grant select, insert, update, delete on alert, chore_job to lifeora_worker;
grant select (id, language, time_zone, alert_settings, modules, closed_at, email) on person to lifeora_worker;
grant select on reminder, task, task_done, chore, membership, person_session to lifeora_worker;

revoke execute on all functions in schema app from public;
grant execute on all functions in schema app to lifeora_app;

-- Closed accounts are erased after 7 days, and items people deleted after 30.
create function app.purge_closed() returns void language sql security definer set search_path = public as $$
  delete from person where closed_at < now() - interval '7 days';
  delete from task where deleted_at < now() - interval '30 days';
$$;
revoke execute on function app.purge_closed from public;
grant execute on function app.purge_closed to lifeora_worker;
