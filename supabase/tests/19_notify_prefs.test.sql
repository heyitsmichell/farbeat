-- Per-type notification prefs (migration 20261130000022)
begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
create function tests.as_user(p_u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_u::text, true);
  execute 'set local role authenticated';
end $f$;
create function tests.mkuser(p_id uuid, p_name text) returns void language plpgsql as $f$
begin
  insert into auth.users (id, email) values (p_id, p_name || '@example.test');
  update public.profiles set display_name = p_name where id = p_id;
end $f$;
grant execute on all functions in schema tests to public;

select plan(8);
select tests.mkuser('00000000-0000-0000-0019-0000000000a1', 'np_a');
select tests.mkuser('00000000-0000-0000-0019-0000000000b1', 'np_b');

select tests.as_user('00000000-0000-0000-0019-0000000000a1');
select public.register_push_token('ExponentPushToken[np19a]', 'ios');
select public.set_live_activity_token(repeat('ab', 40));
select public.set_my_prefs('{"notify":{"hearts":false,"digest":true,"bogus":false,"call":"no"},"urgent_breaks_quiet":"x"}'::jsonb);
select is((select prefs -> 'notify' from public.user_prefs where user_id = '00000000-0000-0000-0019-0000000000a1'),
          '{"hearts": false, "digest": true}'::jsonb, 'notify stores known boolean categories only');
select is((select prefs ? 'urgent_breaks_quiet' from public.user_prefs where user_id = '00000000-0000-0000-0019-0000000000a1'),
          false, 'non-boolean urgent_breaks_quiet is rejected');
select public.set_my_prefs('{"notify":{"call":false},"urgent_breaks_quiet":false}'::jsonb);
select is((select prefs from public.user_prefs where user_id = '00000000-0000-0000-0019-0000000000a1') - 'x',
          '{"notify": {"call": false, "hearts": false, "digest": true}, "urgent_breaks_quiet": false}'::jsonb,
          'notify merges per category; urgent_breaks_quiet stored');

reset role;
insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key) values
  ('00000000-0000-0000-0019-0000000000a1', 'tap', 'T', 'b', '{}'::jsonb, false, 'k1'),
  ('00000000-0000-0000-0019-0000000000a1', 'voice', 'V', 'b', '{}'::jsonb, false, 'k2'),
  ('00000000-0000-0000-0019-0000000000a1', 'weather_updated', null, null, '{}'::jsonb, true, 'k3'),
  ('00000000-0000-0000-0019-0000000000a1', 'visit_live_activity', null, null, '{}'::jsonb, true, 'k4'),
  ('00000000-0000-0000-0019-0000000000a1', 'vibe_urgent', 'U', 'b', '{}'::jsonb, false, 'k5');
create temp table claimed on commit drop as select * from public.svc_claim_due_notifications(100);
grant select on pg_temp.claimed to public;

select is((select count(*)::int from claimed where recipient_id = '00000000-0000-0000-0019-0000000000a1' and collapse_key in ('k1', 'k5')), 0,
          'rows of disabled categories (hearts, call) are not returned');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0019-0000000000a1'
            and collapse_key in ('k1', 'k5') and sent_at is not null), 2, 'suppressed rows are marked handled');
select is((select count(*)::int from claimed where recipient_id = '00000000-0000-0000-0019-0000000000a1' and collapse_key = 'k2'), 1,
          'an enabled (unset) category is still returned');
select is((select count(*)::int from claimed where recipient_id = '00000000-0000-0000-0019-0000000000a1' and collapse_key = 'k3'
            and private.notify_category('weather_updated') is null), 1, 'silent data kinds are never suppressed');
select is((select tokens from claimed where recipient_id = '00000000-0000-0000-0019-0000000000a1' and collapse_key = 'k4'),
          array[repeat('ab', 40)], 'visit_live_activity rows still carry the push-to-start token');

select * from finish();
rollback;
