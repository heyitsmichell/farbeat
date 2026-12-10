begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
create table tests.ctx (k text primary key, v text);
grant all on tests.ctx to public;
create function tests.setv(p_k text, p_v text) returns void language sql as $f$ insert into tests.ctx values (p_k, p_v) on conflict (k) do update set v = excluded.v $f$;
create function tests.v(p_k text) returns text language sql as $f$ select v from tests.ctx where k = p_k $f$;
create function tests.as_user(p_u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_u::text, true);
  execute 'set local role authenticated';
end $f$;
create function tests.as_anon() returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
end $f$;
create function tests.as_admin() returns void language plpgsql as $f$
begin execute 'reset role'; end $f$;
create function tests.mkuser(p_id uuid, p_name text) returns void language plpgsql as $f$
begin
  insert into auth.users (id, email) values (p_id, p_name || '@example.test');
  update public.profiles set display_name = p_name where id = p_id;
end $f$;
-- runs a statement and returns the DETAIL of the error it raises ('no error' when it succeeds)
create function tests.err_detail(p_sql text) returns text language plpgsql as $f$
declare d text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return coalesce(d, 'none');
end $f$;


-- 0035 (R15-46): the push to the partner counts hearts on the RECIPIENT's day; the sender still gets their own day.
select plan(5);
select tests.mkuser(('00000000-0000-0000-0035-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b']) c;
select tests.as_user('00000000-0000-0000-0035-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0035-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
update public.profiles set sleep_start = '00:00', sleep_end = '00:00' where id::text like '00000000-0000-0000-0035-%';
-- Whatever time the test runs: B's (recipient) day started under an hour ago, A's (sender) day started 6-18 h earlier.
-- Offsets are whole hours via Etc/GMT zones (sign inverted: 'Etc/GMT-5' is UTC+5).
select tests.setv('ob', (((24 - extract(hour from now() at time zone 'UTC')::int) + 12) % 24 - 12)::text);
select tests.setv('ob', case when tests.v('ob')::int < -12 then (tests.v('ob')::int + 24)::text else tests.v('ob') end);
select tests.setv('oa', case when tests.v('ob')::int - 6 >= -12 then (tests.v('ob')::int - 6)::text else (tests.v('ob')::int + 18)::text end);
create function tests.tzname(o int) returns text language sql as $f$ select case when o = 0 then 'Etc/GMT' when o > 0 then 'Etc/GMT-' || o else 'Etc/GMT+' || (-o) end $f$;
update public.profiles set timezone = tests.tzname(tests.v('oa')::int) where id = '00000000-0000-0000-0035-00000000000a';
update public.profiles set timezone = tests.tzname(tests.v('ob')::int) where id = '00000000-0000-0000-0035-00000000000b';
select ok(extract(hour from now() at time zone tests.tzname(tests.v('ob')::int)) = 0
      and extract(hour from now() at time zone tests.tzname(tests.v('oa')::int)) >= 6,
  'setup: recipient day just began, sender day began hours ago');
-- a heart from A two hours ago: A's today, B's yesterday
insert into public.taps (id, couple_id, sender_id, created_at)
values (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0035-00000000000a', now() - interval '2 hours');

select tests.as_user('00000000-0000-0000-0035-00000000000a');
select is(public.send_tap(gen_random_uuid()), 2, 'sender count stays on the sender''s day (2 sent today)');
select tests.as_admin();
select is((select (payload->>'today_count')::int from public.notification_outbox
            where recipient_id = '00000000-0000-0000-0035-00000000000b' and kind = 'tap' and not silent), 1,
  'visible push payload counts the recipient''s day (1)');
select is((select body from public.notification_outbox
            where recipient_id = '00000000-0000-0000-0035-00000000000b' and kind = 'tap' and not silent),
  'user_a is thinking of you 💗', 'first heart of the recipient''s day uses the first-heart text');
select is((select (payload->>'today_count')::int from public.notification_outbox
            where recipient_id = '00000000-0000-0000-0035-00000000000b' and kind = 'tap' and collapse_key = 'tap_refresh'), 1,
  'silent widget refresh carries the recipient''s count');

select * from finish();
rollback;
