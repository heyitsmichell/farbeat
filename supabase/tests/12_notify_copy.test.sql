-- QA-O19 / O20 (migration 20261128000015_notify_copy.sql)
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
create function tests.as_admin() returns void language plpgsql as $f$
begin execute 'reset role'; end $f$;
create function tests.mkuser(p_id uuid, p_name text) returns void language plpgsql as $f$
begin
  insert into auth.users (id, email) values (p_id, p_name || '@example.test');
  update public.profiles set display_name = p_name where id = p_id;
end $f$;
create function tests.rows_affected(p_sql text) returns int language plpgsql as $f$
declare n int; begin execute p_sql; get diagnostics n = row_count; return n; end $f$;
grant execute on all functions in schema tests to public;

select plan(10);

select tests.mkuser(('00000000-0000-0000-0015-00000000000'||c)::uuid, 'u15'||c) from unnest(array['a','b']) c;
update public.profiles set display_name = 'Mika' where id = '00000000-0000-0000-0015-00000000000a';
update public.profiles set sleep_start = '00:00', sleep_end = '00:00';
select tests.as_user('00000000-0000-0000-0015-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0015-00000000000b');
select tests.setv('couple', public.join_couple_by_code(tests.v('code'))::text);

-- ===== QA-O20: first heart alerts, a quick second stays quiet, a heart after 3 quiet hours alerts with a count
select tests.as_user('00000000-0000-0000-0015-00000000000a');
select is(public.send_tap(gen_random_uuid()), 1, 'first heart');
select is(public.send_tap(gen_random_uuid()), 2, 'second heart');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0015-00000000000b' and kind = 'tap' and not silent), 1, 'quick second heart stays silent');
select is((select body from public.notification_outbox where recipient_id = '00000000-0000-0000-0015-00000000000b' and kind = 'tap' and not silent), 'Mika is thinking of you 💗', 'first heart copy');
update public.notification_outbox set created_at = now() - interval '4 hours' where recipient_id = '00000000-0000-0000-0015-00000000000b' and kind = 'tap';
select tests.as_user('00000000-0000-0000-0015-00000000000a');
select is(public.send_tap(gen_random_uuid()), 3, 'third heart');
select tests.as_admin();
select is((select body from public.notification_outbox where recipient_id = '00000000-0000-0000-0015-00000000000b' and kind = 'tap' and not silent order by created_at desc limit 1),
  'Mika sent you 3 hearts today 💗', 'heart after 3 quiet hours alerts again with the count');

-- ===== QA-O19: digest names the partner
update public.profiles set sleep_start = ((now() at time zone timezone)::time - interval '1 hour'), sleep_end = ((now() at time zone timezone)::time + interval '1 hour')
  where id = '00000000-0000-0000-0015-00000000000b';
select tests.as_user('00000000-0000-0000-0015-00000000000a');
select is(public.send_tap(gen_random_uuid()), 4, 'heart during sleep');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0015-00000000000b' and kind = 'tap' and (payload->>'today_count')::int = 4 and not silent), 0, 'no alert while asleep');
select tests.as_user('00000000-0000-0000-0015-00000000000a');
select lives_ok($$select public.send_touch(gen_random_uuid(), null)$$, 'touch during sleep queues a digest');
select tests.as_admin();
select is((select body from public.notification_outbox where recipient_id = '00000000-0000-0000-0015-00000000000b' and kind = 'digest' and sent_at is null),
  'Mika left you something while you slept 💌', 'digest names the partner');

select * from finish();
rollback;
