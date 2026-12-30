-- People, consent, sessions and households.
-- The server connects as lifeora_app, which is subject to every row-level rule below.
-- app.user_id is set for each request, inside its transaction.
create schema if not exists app;

do $$ begin
  if not exists (select from pg_roles where rolname = 'lifeora_app') then create role lifeora_app nologin; end if;
  if not exists (select from pg_roles where rolname = 'lifeora_worker') then create role lifeora_worker nologin; end if;
end $$;
grant usage on schema app, public to lifeora_app, lifeora_worker;

create function app.uid() returns uuid language sql stable as
$$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

create table person (
  id uuid primary key,
  name text not null default '',
  email text unique,
  phone text unique,
  adult_confirmed_at timestamptz not null,
  setup_done_at timestamptz,
  language text not null default 'en' check (language in ('en', 'hi')),
  chat_language text not null default 'en' check (chat_language in ('en', 'hi', 'hinglish')),
  country text not null default 'IN' check (country ~ '^[A-Z]{2}$'),
  currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  time_zone text not null default 'Asia/Kolkata',
  style text not null default 'friendly' check (style in ('friendly', 'formal', 'brief')),
  wake_at time not null default '06:30',
  sleep_at time not null default '22:30',
  diet text check (diet in ('vegetarian', 'egg', 'non_vegetarian', 'vegan')),
  avoid_foods text[] not null default '{}',
  interests text[] not null default '{}',
  work jsonb not null default '{}',
  family jsonb not null default '{}',
  modules text[] not null default '{plan,chores}',
  field_sharing jsonb not null default '{}',
  alert_settings jsonb not null default '{}',
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create table consent (
  person_id uuid not null references person on delete cascade,
  category text not null check (category in ('health', 'pregnancy', 'money', 'memory', 'email', 'children', 'assistant')),
  granted boolean not null,
  wording_version text not null,
  at timestamptz not null default now(),
  id bigint generated always as identity primary key
);
create index on consent (person_id, category, id desc);

create table person_session (
  id text primary key,
  person_id uuid not null references person on delete cascade,
  label text not null default 'Unknown device',
  push_token text,
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index on person_session (person_id);

create table household (
  id uuid primary key,
  name text not null check (length(name) between 1 and 80),
  area text not null default '',
  rooms text[] not null default '{}',
  members_can_assign boolean not null default false,
  members_can_spend boolean not null default false,
  created_at timestamptz not null default now()
);

create table membership (
  household_id uuid not null references household on delete cascade,
  person_id uuid not null references person on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, person_id)
);
create index on membership (person_id);
create unique index one_owner on membership (household_id) where role = 'owner';

create table invitation (
  id uuid primary key,
  household_id uuid not null references household on delete cascade,
  invited_by uuid references person on delete set null,
  sent_to text,
  token_hash text not null unique,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  cancelled_at timestamptz
);

create table household_note (
  id uuid primary key,
  household_id uuid not null references household on delete cascade,
  author_id uuid references person on delete set null,
  body text not null check (length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

-- "Something changed" signals. They never hold content.
create table change_signal (
  seq bigint generated always as identity primary key,
  household_id uuid not null references household on delete cascade,
  area text not null,
  actor_id uuid references person on delete set null,
  at timestamptz not null default now()
);
create index on change_signal (household_id, seq);

-- These run as the table owner, so a rule can look at membership without looping back into itself.
create function app.role_in(h uuid) returns text language sql stable security definer set search_path = public as
$$ select role from membership where household_id = h and person_id = app.uid() $$;
create function app.is_member(h uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from membership where household_id = h and person_id = app.uid()) $$;
create function app.manages(h uuid) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce(app.role_in(h) in ('owner', 'admin'), false) $$;
create function app.can_assign(h uuid) returns boolean language sql stable security definer set search_path = public as
$$ select app.manages(h) or (app.is_member(h) and (select members_can_assign from household where id = h)) $$;
create function app.shares_home(p uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from membership a join membership b using (household_id)
                  where a.person_id = app.uid() and b.person_id = p) $$;

alter table person enable row level security;
alter table consent enable row level security;
alter table person_session enable row level security;
alter table household enable row level security;
alter table membership enable row level security;
alter table invitation enable row level security;
alter table household_note enable row level security;
alter table change_signal enable row level security;

create policy own on person for all to lifeora_app using (id = app.uid()) with check (id = app.uid());
create policy own on consent for select to lifeora_app using (person_id = app.uid());
create policy own_add on consent for insert to lifeora_app with check (person_id = app.uid());
create policy own on person_session for all to lifeora_app using (person_id = app.uid()) with check (person_id = app.uid());

create policy see on household for select to lifeora_app using (app.is_member(id));
create policy change on household for update to lifeora_app using (app.manages(id)) with check (app.manages(id));
create policy remove on household for delete to lifeora_app using (app.role_in(id) = 'owner');
create policy see on membership for select to lifeora_app using (app.is_member(household_id));
create policy manage on invitation for all to lifeora_app using (app.manages(household_id)) with check (app.manages(household_id));
create policy see on household_note for select to lifeora_app using (app.is_member(household_id));
create policy add on household_note for insert to lifeora_app with check (app.is_member(household_id) and author_id = app.uid());
create policy remove on household_note for delete to lifeora_app using (author_id = app.uid() or app.manages(household_id));
create policy see on change_signal for select to lifeora_app using (app.is_member(household_id));
create policy add on change_signal for insert to lifeora_app with check (app.is_member(household_id) and actor_id = app.uid());

grant select, insert, update, delete on person, household_note, person_session to lifeora_app;
grant select, insert on consent, change_signal to lifeora_app;
grant select, update, delete on household to lifeora_app;
grant select on membership to lifeora_app;
grant select, insert, update on invitation to lifeora_app;
grant usage on all sequences in schema public to lifeora_app;

-- Membership only changes through these functions, so the role rules cannot be bypassed.
create function app.create_household(h uuid, n text, a text, r text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if app.uid() is null then raise exception 'not_signed_in'; end if;
  insert into household (id, name, area, rooms) values (h, n, a, r);
  insert into membership (household_id, person_id, role) values (h, app.uid(), 'owner');
end $$;

create function app.preview_invitation(t text)
returns table (household_id uuid, household_name text, invited_by text, member_count int, state text)
language sql stable security definer set search_path = public as $$
  select h.id, h.name, p.name, (select count(*)::int from membership m where m.household_id = h.id),
         case when i.cancelled_at is not null then 'cancelled'
              when i.accepted_at is not null then 'used'
              when i.expires_at < now() then 'expired' else 'open' end
  from invitation i join household h on h.id = i.household_id left join person p on p.id = i.invited_by
  where i.token_hash = t and app.uid() is not null $$;

create function app.accept_invitation(t text) returns uuid
language plpgsql security definer set search_path = public as $$
declare i invitation;
begin
  select * into i from invitation where token_hash = t for update;
  if i.id is null then raise exception 'invitation_not_found'; end if;
  if i.cancelled_at is not null or i.accepted_at is not null or i.expires_at < now() then raise exception 'invitation_closed'; end if;
  insert into membership (household_id, person_id, role) values (i.household_id, app.uid(), 'member') on conflict do nothing;
  update invitation set accepted_at = now() where id = i.id;
  return i.household_id;
end $$;

create function app.set_role(h uuid, p uuid, r text) returns void
language plpgsql security definer set search_path = public as $$
declare target text := (select role from membership where household_id = h and person_id = p);
begin
  if coalesce(app.role_in(h), '') <> 'owner' then raise exception 'forbidden'; end if;
  if target is null then raise exception 'not_found'; end if;
  if r = 'owner' then
    if p = app.uid() then return; end if;
    update membership set role = 'admin' where household_id = h and person_id = app.uid();
  elsif p = app.uid() then raise exception 'owner_must_transfer';
  end if;
  update membership set role = r where household_id = h and person_id = p;
end $$;

create function app.co_members(h uuid) returns table (person_id uuid, name text, role text, joined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, m.role, m.joined_at from membership m join person p on p.id = m.person_id
  where m.household_id = h and app.is_member(h) order by m.joined_at $$;
