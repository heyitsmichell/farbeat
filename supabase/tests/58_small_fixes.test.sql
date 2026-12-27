-- Migration 20261227000066_small_fixes.sql: QA-P2-275, QA-P2-215, QA-P2-216 (zone) and svc_export_safety.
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
create function tests.uid(c text) returns uuid language sql as $f$ select ('00000000-0000-0000-0066-00000000000' || c)::uuid $f$;
create function tests.pair(p_a text, p_b text) returns uuid language plpgsql as $f$
declare v_code text; v_couple uuid;
begin
  perform tests.as_user(tests.uid(p_a));
  select invite_code into v_code from public.create_invite();
  perform tests.as_user(tests.uid(p_b));
  v_couple := public.join_couple_by_code(v_code);
  perform tests.as_admin();
  return v_couple;
end $f$;

select plan(20);

insert into auth.users (id, email) select tests.uid(c), c || '@w66.test' from unnest(array['a','b','c']) c;
update public.profiles set display_name = 'user_' || right(id::text, 1), sleep_start = '00:00', sleep_end = '00:00'
 where id::text like '00000000-0000-0000-0066-%';

-- ---------------------------------------------------------------- QA-P2-275
select tests.setv('old', tests.pair('a', 'b')::text);
select tests.as_user(tests.uid('a'));
select is(public.send_tap(gen_random_uuid()), 1, 'first heart in the first couple');
select tests.as_admin();
select private.unpair_user(tests.uid('a'));
select tests.setv('couple', tests.pair('a', 'b')::text);
select tests.as_user(tests.uid('a'));
select tests.setv('tap', gen_random_uuid()::text);
select is(public.send_tap(tests.v('tap')::uuid), 1, 'pairing again the same day starts the count at 1');
select is(public.send_tap(tests.v('tap')::uuid), 1, 'a replay says the same');
select tests.as_admin();
insert into public.taps (id, couple_id, sender_id)
select gen_random_uuid(), tests.v('old')::uuid, tests.uid('a') from generate_series(1, 198);
select tests.as_user(tests.uid('a'));
select throws_ok($$select public.send_tap(gen_random_uuid())$$, 'P0001', null, 'the daily limit still counts every couple');
select tests.as_admin();

-- ---------------------------------------------------------------- QA-P2-215
create function tests.start() returns timestamptz language sql as $f$
  select countdown_started_at from public.couples where id = tests.v('couple')::uuid $f$;
-- pretend the open visit and its countdown began two days ago
create function tests.age() returns void language sql as $f$
  update public.couples set countdown_started_at = now() - interval '2 days' where id = tests.v('couple')::uuid;
  update public.visits set created_at = now() - interval '2 days' where couple_id = tests.v('couple')::uuid;
$f$;
create function tests.save(p_id text, p_in interval) returns void language sql as $f$
  select public.upsert_visit(p_id::uuid, now() + p_in, null, 'both', null, null, null, null, 'booked') $f$;

select tests.as_user(tests.uid('a'));
select tests.save('00000000-0000-0000-0066-0000000000f1', interval '10 days');
select tests.as_admin();
select is(tests.start(), now(), 'a first visit starts the countdown');
select tests.age();
select tests.as_user(tests.uid('a'));
select tests.save('00000000-0000-0000-0066-0000000000f1', interval '20 days');
select tests.as_admin();
select is(tests.start(), now() - interval '2 days', 'moving the date in the planner keeps the start');
select tests.as_user(tests.uid('b'));
update public.couples set next_visit_at = now() + interval '5 days' where id = tests.v('couple')::uuid;
select tests.as_admin();
select is(tests.start(), now() - interval '2 days', 'moving it from the old app keeps the start');
select tests.as_user(tests.uid('a'));
select public.cancel_visit('00000000-0000-0000-0066-0000000000f1');
select tests.save('00000000-0000-0000-0066-0000000000f2', interval '10 days');
select tests.as_admin();
select is(tests.start(), now(), 'a visit after a cancelled one starts fresh');
select tests.age();
update public.visits set arrive_at = now() - interval '3 days', leave_at = now() - interval '1 day'
 where id = '00000000-0000-0000-0066-0000000000f2';
select tests.as_user(tests.uid('a'));
select tests.save('00000000-0000-0000-0066-0000000000f3', interval '30 days');
select tests.as_admin();
select is(tests.start(), now(), 'a visit after an ended one starts fresh');

-- ---------------------------------------------------------------- QA-P2-216
-- a lives at UTC+14, b at UTC-11; 23:30 UTC on 1 June is 2 June for a and 1 June for b
update public.profiles set timezone = 'Etc/GMT-14' where id = tests.uid('a');
update public.profiles set timezone = 'Etc/GMT+11' where id = tests.uid('b');
create function tests.has(p_traveler uuid, p_tz text, p_day date) returns boolean language sql as $f$
  select private.visit_has_day(jsonb_populate_record(v, jsonb_build_object('traveler_id', p_traveler, 'place_tz', p_tz,
           'arrive_at', '2030-06-01 23:30+00', 'leave_at', '2030-06-03 23:30+00')), p_day)
    from public.visits v where v.id = '00000000-0000-0000-0066-0000000000f3' $f$;
select ok(tests.has(tests.uid('b'), null, '2030-06-04') and not tests.has(tests.uid('b'), null, '2030-06-01'),
  'b travels: days are counted where a lives');
select ok(tests.has(tests.uid('a'), null, '2030-06-01') and not tests.has(tests.uid('a'), null, '2030-06-04'),
  'a travels: days are counted where b lives');
select ok(tests.has(null, null, '2030-06-01') and tests.has(null, null, '2030-06-04'), 'both travel: either zone counts');
select ok(not tests.has(null, null, '2030-05-31') and not tests.has(null, null, '2030-06-05'), 'but nothing outside both');
select ok(tests.has(tests.uid('a'), 'Etc/GMT', '2030-06-03') and not tests.has(tests.uid('a'), 'Etc/GMT', '2030-06-04'),
  'a place with a zone is unchanged');

-- ---------------------------------------------------------------- export
insert into private.blocks (blocker_id, blocked_id, blocked_name, couple_id)
values (tests.uid('a'), tests.uid('c'), 'user_c', gen_random_uuid()),
       (tests.uid('b'), tests.uid('a'), 'user_a', gen_random_uuid());
insert into private.reports (id, reporter_id, reported_id, couple_id, kind, reason, note, snapshot, handled_at, handled_note)
values (gen_random_uuid(), tests.uid('a'), tests.uid('c'), gen_random_uuid(), 'person', 'other', 'mine', '{"x":1}', now(), 'internal'),
       (gen_random_uuid(), tests.uid('b'), tests.uid('a'), gen_random_uuid(), 'person', 'hurtful', 'theirs', null, null, null);
select is(public.svc_export_safety(tests.uid('a'))->'blocks',
  jsonb_build_array(jsonb_build_object('created_at', now(), 'blocked_name', 'user_c')), 'own blocks only');
select is(public.svc_export_safety(tests.uid('a'))->'reports',
  jsonb_build_array(jsonb_build_object('created_at', now(), 'kind', 'person', 'reason', 'other', 'note', 'mine')),
  'own reports only, without snapshot or handling');
select ok(has_function_privilege('service_role', 'public.svc_export_safety(uuid)', 'execute'), 'service_role may call it');
select ok(not has_function_privilege('authenticated', 'public.svc_export_safety(uuid)', 'execute'), 'signed-in users may not');
select ok(not has_function_privilege('anon', 'public.svc_export_safety(uuid)', 'execute'), 'anon may not');
select ok(not has_function_privilege('authenticated', 'private.trg_countdown_start()', 'execute'), 'trigger function stays closed');

select * from finish();
rollback;
