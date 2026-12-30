-- Tasks, events, routines, chores and exchanges.
create table task (
  id uuid primary key,
  owner_id uuid not null references person on delete cascade,
  household_id uuid references household on delete set null,   -- set only when shared
  kind text not null check (kind in ('task', 'event', 'reminder')),
  title text not null check (length(title) between 1 and 200),
  notes text not null default '',
  place text not null default '',
  area text not null default 'personal' check (area in ('work', 'home', 'personal')),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  starts_at timestamptz,            -- a due date without a time is stored as midnight with all_day
  ends_at timestamptz,
  all_day boolean not null default false,
  time_zone text not null,
  repeat jsonb,
  is_protected boolean not null default false,
  outdoor boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (ends_at is null or ends_at > starts_at),
  check (kind <> 'event' or (starts_at is not null and ends_at is not null)),
  check (repeat is null or starts_at is not null)
);
create index on task (owner_id, starts_at);
create index on task (household_id, starts_at);

create table task_done (              -- one row for each finished occurrence; items that do not repeat use 1970-01-01
  task_id uuid not null references task on delete cascade,
  occurs_on date not null,
  done_by uuid references person on delete set null,
  done_at timestamptz not null default now(),
  primary key (task_id, occurs_on)
);

create table chore (
  id uuid primary key,
  owner_id uuid references person on delete set null,
  household_id uuid references household on delete cascade,
  title text not null check (length(title) between 1 and 120),
  room text not null default '',
  kind text not null default 'other' check (kind in ('cleaning', 'kitchen', 'bathroom', 'laundry', 'garbage', 'maintenance', 'other')),
  effort int not null default 2 check (effort between 1 and 5),
  starts_at timestamptz not null,
  time_zone text not null,
  repeat jsonb,
  assignees uuid[] not null default '{}',   -- more than one means they take turns
  steps jsonb not null default '[]',        -- [{name, afterMinutes, assignee?}]
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (owner_id is not null or household_id is not null)
);
create index on chore (household_id);

create table chore_job (
  id uuid primary key default gen_random_uuid(),
  chore_id uuid not null references chore on delete cascade,
  household_id uuid references household on delete cascade,
  owner_id uuid references person on delete cascade,        -- for people without a household
  due_at timestamptz not null,
  step int not null default 0,
  step_name text not null default '',
  effort numeric(4,2) not null,
  assignee_id uuid references person on delete set null,
  done_at timestamptz,
  done_by uuid references person on delete set null,
  unique (chore_id, due_at, step)
);
create index on chore_job (household_id, due_at);
create index on chore_job (assignee_id, due_at);

create table exchange (
  id uuid primary key,
  household_id uuid not null references household on delete cascade,
  job_id uuid not null references chore_job on delete cascade,
  from_id uuid not null references person on delete cascade,
  to_id uuid not null references person on delete cascade,
  in_return_job_id uuid references chore_job on delete cascade,
  state text not null default 'open' check (state in ('open', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  check (from_id <> to_id)
);
create unique index one_open_exchange on exchange (job_id) where state = 'open';

alter table task enable row level security;
alter table task_done enable row level security;
alter table chore enable row level security;
alter table chore_job enable row level security;
alter table exchange enable row level security;

create policy see on task for select to lifeora_app
  using (owner_id = app.uid() or (household_id is not null and app.is_member(household_id)));
create policy add on task for insert to lifeora_app
  with check (owner_id = app.uid() and (household_id is null or app.is_member(household_id)));
create policy change on task for update to lifeora_app
  using (owner_id = app.uid()) with check (owner_id = app.uid() and (household_id is null or app.is_member(household_id)));

create policy see on task_done for select to lifeora_app using (exists (select 1 from task t where t.id = task_id));
create policy add on task_done for insert to lifeora_app
  with check (done_by = app.uid() and exists (select 1 from task t where t.id = task_id));
create policy undo on task_done for delete to lifeora_app using (exists (select 1 from task t where t.id = task_id));

create policy see on chore for select to lifeora_app
  using (case when household_id is null then owner_id = app.uid() else app.is_member(household_id) end);
create policy add on chore for insert to lifeora_app
  with check (owner_id = app.uid() and (household_id is null or app.can_assign(household_id)));
create policy change on chore for update to lifeora_app
  using (case when household_id is null then owner_id = app.uid() else app.can_assign(household_id) end)
  with check (case when household_id is null then owner_id = app.uid() else app.can_assign(household_id) end);

create policy see on chore_job for select to lifeora_app
  using (case when household_id is null then owner_id = app.uid() else app.is_member(household_id) end);
create policy add on chore_job for insert to lifeora_app
  with check (exists (select 1 from chore c where c.id = chore_id and c.household_id is not distinct from chore_job.household_id)
              and (household_id is not null or owner_id = app.uid()));
create policy change on chore_job for update to lifeora_app
  using (assignee_id = app.uid() or (household_id is null and owner_id = app.uid()) or app.can_assign(household_id)
         or (assignee_id is null and app.is_member(household_id)))   -- anyone at home may pick up an unassigned chore
  with check (assignee_id = app.uid() or (household_id is null and owner_id = app.uid()) or app.can_assign(household_id));
create policy remove on chore_job for delete to lifeora_app
  using (done_at is null and ((household_id is null and owner_id = app.uid()) or app.can_assign(household_id)));

create policy see on exchange for select to lifeora_app using (app.is_member(household_id));
create policy ask on exchange for insert to lifeora_app
  with check (from_id = app.uid() and app.is_member(household_id)
              and exists (select 1 from chore_job j where j.id = job_id and j.assignee_id = app.uid()
                          and j.household_id = exchange.household_id and j.done_at is null));

grant select, insert, update on task, chore to lifeora_app;
grant select, insert, delete on task_done to lifeora_app;
grant select, insert, update, delete on chore_job to lifeora_app;
grant select, insert on exchange to lifeora_app;

create function app.answer_exchange(x uuid, accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare e exchange; mine uuid; theirs uuid;
begin
  select * into e from exchange where id = x for update;
  if e.id is null or not app.is_member(e.household_id) then raise exception 'not_found'; end if;
  if e.state <> 'open' then raise exception 'exchange_closed'; end if;
  if e.from_id = app.uid() and not accept then
    update exchange set state = 'withdrawn', answered_at = now() where id = x; return;
  end if;
  if e.to_id <> app.uid() then raise exception 'forbidden'; end if;
  if accept then
    select assignee_id into mine from chore_job where id = e.job_id and done_at is null for update;
    if mine is distinct from e.from_id then raise exception 'exchange_closed'; end if;
    if e.in_return_job_id is not null then
      select assignee_id into theirs from chore_job where id = e.in_return_job_id and done_at is null for update;
      if theirs is distinct from e.to_id then raise exception 'exchange_closed'; end if;
      update chore_job set assignee_id = e.from_id where id = e.in_return_job_id;
    end if;
    update chore_job set assignee_id = e.to_id where id = e.job_id;
  end if;
  update exchange set state = case when accept then 'accepted' else 'declined' end, answered_at = now() where id = x;
end $$;

-- Leaving or being removed: shared access ends and open chores become unassigned.
create function app.end_membership(h uuid, p uuid) returns void
language plpgsql security definer set search_path = public as $$
declare mine text := app.role_in(h); target text := (select role from membership where household_id = h and person_id = p);
begin
  if target is null or mine is null then raise exception 'not_found'; end if;
  if target = 'owner' then raise exception 'owner_must_transfer'; end if;
  if p <> app.uid() and mine not in ('owner', 'admin') then raise exception 'forbidden'; end if;
  update chore_job set assignee_id = null where household_id = h and assignee_id = p and done_at is null;
  update chore set assignees = array_remove(assignees, p),
    steps = (select coalesce(jsonb_agg(case when s ->> 'assignee' = p::text then s - 'assignee' else s end), '[]') from jsonb_array_elements(steps) s)
    where household_id = h;
  update exchange set state = 'withdrawn', answered_at = now() where household_id = h and state = 'open' and p in (from_id, to_id);
  update task set household_id = null where household_id = h and owner_id = p;   -- their own items become private again
  delete from membership where household_id = h and person_id = p;
end $$;

-- Busy times only: no titles, places or owners' details leave this function.
create function app.busy_items(p uuid) returns table (starts_at timestamptz, ends_at timestamptz, time_zone text, repeat jsonb)
language sql stable security definer set search_path = public as $$
  select t.starts_at, t.ends_at, t.time_zone, t.repeat from task t
  where t.owner_id = p and t.deleted_at is null and t.ends_at is not null
    and (p = app.uid() or app.shares_home(p)) $$;
create function app.day_shape(p uuid) returns table (wake_at time, sleep_at time, time_zone text, work jsonb)
language sql stable security definer set search_path = public as $$
  select wake_at, sleep_at, time_zone, jsonb_strip_nulls(jsonb_build_object('start', work -> 'start', 'end', work -> 'end', 'days', work -> 'days'))
  from person where id = p and (p = app.uid() or app.shares_home(p)) $$;
