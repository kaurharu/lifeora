-- Sign-in codes, used when AUTH_MODE is "codes". With Supabase sign-in this table stays empty.
create table sign_in_code (
  sent_to text primary key,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  sent_count int not null default 1,
  window_start timestamptz not null default now()
);
alter table sign_in_code enable row level security;   -- no policy: only the functions below can reach it

create function app.keep_code(t text, h text) returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into sign_in_code as c (sent_to, code_hash, expires_at) values (t, h, now() + interval '10 minutes')
  on conflict (sent_to) do update set code_hash = h, expires_at = now() + interval '10 minutes', attempts = 0,
    sent_count = case when c.window_start < now() - interval '1 hour' then 1 else c.sent_count + 1 end,
    window_start = case when c.window_start < now() - interval '1 hour' then now() else c.window_start end
  where c.window_start < now() - interval '1 hour' or c.sent_count < 5;
  return found;
end $$;

-- Returns 'ok', 'wrong' or 'expired'. A code works once and allows five tries.
create function app.use_code(t text, h text) returns text language plpgsql security definer set search_path = public as $$
declare c sign_in_code;
begin
  select * into c from sign_in_code where sent_to = t for update;
  if c.sent_to is null or c.expires_at < now() or c.attempts >= 5 then return 'expired'; end if;
  if c.code_hash <> h then update sign_in_code set attempts = attempts + 1 where sent_to = t; return 'wrong'; end if;
  update sign_in_code set expires_at = now() - interval '1 second' where sent_to = t;
  return 'ok';
end $$;

create function app.find_person(t text) returns uuid language sql stable security definer set search_path = public as
$$ select id from person where (email = t or phone = t) and closed_at is null $$;

revoke execute on function app.keep_code, app.use_code, app.find_person from public;
grant execute on function app.keep_code, app.use_code, app.find_person to lifeora_app;
