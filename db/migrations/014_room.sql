-- How many people may join, and how many codes may go to addresses that have no account yet.
-- The second limit keeps strangers from using up the day's emails, so that people with an account can still sign in.
create function app.room_for(t text, people int, new_codes int) returns text language sql stable security definer set search_path = public as $$
  select case when app.find_person(t) is not null then 'ok'
    when people > 0 and (select count(*) from person where closed_at is null) >= people then 'full'
    when new_codes > 0 and (select coalesce(sum(c.sent_count), 0) from sign_in_code c where c.window_start > now() - interval '1 day' and app.find_person(c.sent_to) is null) >= new_codes then 'too_many'
    else 'ok' end $$;
revoke execute on function app.room_for from public; grant execute on function app.room_for to lifeora_app;
