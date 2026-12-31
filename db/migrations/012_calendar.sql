-- The work roster: one row for each day the person has set. A null name means a day off. Only the person can read it.
create table roster_day (
  owner_id uuid not null references person on delete cascade, day date not null,
  name text check (length(name) between 1 and 40), starts text check (starts ~ '^[0-2][0-9]:[0-5][0-9]$'), ends text check (ends ~ '^[0-2][0-9]:[0-5][0-9]$'),
  primary key (owner_id, day), check ((name is null) = (starts is null) and (name is null) = (ends is null))
);
alter table roster_day enable row level security;
create policy mine on roster_day to lifeora_app using (owner_id = app.uid()) with check (owner_id = app.uid());
grant select, insert, update, delete on roster_day to lifeora_app;
