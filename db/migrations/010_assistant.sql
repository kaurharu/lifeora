-- The AI assistant. Everything a person says to it is encrypted, readable only by them, and deleted after a day without a message.
alter table person add column assistant jsonb not null default '{}', add column plans_made jsonb not null default '{}';
create table assistant_turn (
  id uuid primary key, person_id uuid not null references person on delete cascade, sealed bytea not null, created_at timestamptz not null default clock_timestamp()
);
create index on assistant_turn (person_id, created_at);
-- A change the assistant suggests. Nothing happens until the person says yes.
create table assistant_action (
  id uuid primary key, person_id uuid not null references person on delete cascade, turn_id uuid references assistant_turn on delete cascade, sealed bytea not null,
  state text not null default 'waiting' check (state in ('waiting', 'doing', 'done', 'no')), created_at timestamptz not null default clock_timestamp()
);
create index on assistant_action (person_id, created_at);
create table memory (
  id uuid primary key, person_id uuid not null references person on delete cascade, sealed bytea not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on memory (person_id);
create table assistant_use (person_id uuid not null references person on delete cascade, day date not null, messages int not null default 0, primary key (person_id, day));
do $$ declare x text; begin
  foreach x in array array['assistant_turn', 'assistant_action', 'memory', 'assistant_use'] loop
    execute format('alter table %I enable row level security', x);
    execute format('create policy mine on %I to lifeora_app using (person_id = app.uid()) with check (person_id = app.uid())', x);
    execute format('grant select, insert, update, delete on %I to lifeora_app', x);
  end loop;
end $$;
-- What the AI service cost everyone together, in millionths of a dollar. Holds no names.
create table assistant_cost (month text primary key, micros bigint not null default 0);
alter table assistant_cost enable row level security;
create function app.assistant_cost(add bigint) returns bigint language sql security definer set search_path = public as $$
  insert into assistant_cost (month, micros) values (to_char(now() at time zone 'UTC', 'YYYY-MM'), greatest(add, 0))
  on conflict (month) do update set micros = assistant_cost.micros + greatest(add, 0) returning micros $$;
revoke execute on function app.assistant_cost from public; grant execute on function app.assistant_cost to lifeora_app;
-- Deletes chats a day after their last message, and suggestions nobody answered.
create function app.sweep_assistant() returns void language sql security definer set search_path = public as $$
  delete from assistant_turn t where (select max(created_at) from assistant_turn n where n.person_id = t.person_id) < now() - interval '24 hours';
  delete from assistant_action where turn_id is null and created_at < now() - interval '24 hours';
  delete from assistant_use where day < current_date - 40; $$;
revoke execute on function app.sweep_assistant from public; grant execute on function app.sweep_assistant to lifeora_worker;
