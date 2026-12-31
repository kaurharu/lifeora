-- One inbox opens one account. Gmail ignores dots and capitals, so "Jo.Lee@gmail.com" and "jolee@googlemail.com" are the same inbox.
create function app.contact_key(t text) returns text language sql immutable set search_path = public as $$
  select case when lower(t) ~ '@(gmail|googlemail)\.com$' then replace(split_part(lower(t), '@', 1), '.', '') || '@gmail.com' else lower(t) end $$;

-- A closed account keeps its details for 7 days. Its email can already be used for a new account.
alter table person drop constraint person_email_key, drop constraint person_phone_key;
create unique index person_email_key on person (email) where closed_at is null;
create unique index person_phone_key on person (phone) where closed_at is null;
create index on person (app.contact_key(email));

-- Accounts made before this rule stay as they are: the exact spelling wins, then the oldest account.
create or replace function app.find_person(t text) returns uuid language sql stable security definer set search_path = public as $$
  select id from person where closed_at is null and (phone = t or app.contact_key(email) = app.contact_key(t))
  order by (coalesce(email = t, false) or coalesce(phone = t, false)) desc, created_at, id limit 1 $$;

-- Gives the account that this address opens, and makes one only when there is none. Two sign-ins at once cannot make two.
create function app.open_account(p uuid, t text) returns uuid language plpgsql security definer set search_path = public as $$
declare found_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(app.contact_key(t), 1));
  found_id := app.find_person(t); if found_id is not null then return found_id; end if;
  insert into person (id, email, phone, adult_confirmed_at) values (p, case when t like '%@%' then t end, case when t not like '%@%' then t end, now());
  return p;
end $$;

-- Adds an email or phone number that the person proved with a code. False when another account has it, or this one has one already.
create function app.add_contact(t text) returns boolean language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(app.contact_key(t), 1));
  if app.uid() is null or app.find_person(t) is not null then return false; end if;
  if t like '%@%' then update person set email = t where id = app.uid() and email is null and closed_at is null;
  else update person set phone = t where id = app.uid() and phone is null and closed_at is null; end if;
  return found;
end $$;

-- A phone number the person wrote down. It is not proved, so it never signs anyone in.
alter table person add column own_phone text check (own_phone ~ '^\+[1-9]\d{7,14}$');

create table person_password (
  person_id uuid primary key references person on delete cascade,
  hash text not null,
  fails int not null default 0,
  locked_until timestamptz,
  set_at timestamptz not null default now()
);
alter table person_password enable row level security;   -- no policy: only the functions below can reach it

-- Each try is counted before the answer is known, so many tries at once cannot slip through. Five wrong ones close it for 15 minutes.
create function app.password_try(p uuid) returns table (hash text, locked boolean) language plpgsql security definer set search_path = public as $$
declare w person_password;
begin
  select * into w from person_password x where x.person_id = p for update;
  if w.person_id is null then return; end if;
  if w.locked_until > now() then return query select null::text, true; return; end if;
  update person_password x set fails = case when x.fails >= 4 then 0 else x.fails + 1 end, locked_until = case when x.fails >= 4 then now() + interval '15 minutes' end where x.person_id = p;
  return query select w.hash, false;
end $$;
create function app.password_right(p uuid) returns void language sql security definer set search_path = public as $$
  update person_password set fails = 0, locked_until = null where person_id = p $$;
create function app.set_password(h text) returns void language sql security definer set search_path = public as $$
  insert into person_password (person_id, hash) select app.uid(), h where app.uid() is not null
  on conflict (person_id) do update set hash = excluded.hash, fails = 0, locked_until = null, set_at = now() $$;
create function app.has_password() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from person_password where person_id = app.uid()) $$;

create or replace function app.is_owner(contact text) returns boolean language sql stable security definer set search_path = public as $$
  select contact <> '' and exists (select 1 from person where id = app.uid() and closed_at is null and (app.contact_key(email) = app.contact_key(contact) or phone = contact)) $$;

revoke execute on function app.open_account, app.add_contact, app.password_try, app.password_right, app.set_password, app.has_password from public;
grant execute on function app.open_account, app.add_contact, app.password_try, app.password_right, app.set_password, app.has_password, app.contact_key to lifeora_app;
