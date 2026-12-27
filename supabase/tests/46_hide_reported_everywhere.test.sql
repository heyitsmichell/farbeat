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
create function tests.history() returns text language plpgsql as $f$
declare d text;
begin
  perform public.start_game('c7100000-0000-0000-0000-000000000009', 'remember', '{}'::jsonb);
  return 'started';
exception when others then get stacked diagnostics d = pg_exception_detail; return d;
end $f$;
select plan(9);
select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b']) c;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
insert into public.user_entitlements (user_id, is_active, expires_at) values ('00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days');
select private.recompute_couple_premium(tests.v('couple1')::uuid);
insert into public.memories (id, couple_id, user_id, kind, caption, milestone_date) values
  ('c0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'milestone', 'Our date', '2026-12-24');
insert into public.letters (id, couple_id, author_id, recipient_id, title, unlock_type, opened_at) values
  ('d0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'Opened', 'feeling', now());
insert into public.doodles (id, couple_id, sender_id, recipient_id, kind, photo_path, caption, created_at) values
  ('f0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'photo', 'x/1.jpg', 'Older', now() - interval '1 hour'),
  ('f0000000-0000-0000-0000-000000000002', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'photo', 'x/2.jpg', 'Newer', now());
insert into public.date_sessions (id, couple_id, title, minutes, steps, created_by, started_at, step, finished_at, memory_id) values
  ('a0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, 'Tea', 30, '[]'::jsonb, '00000000-0000-0000-0000-00000000000a', now() - interval '1 hour', 1, now(), 'c0000000-0000-0000-0000-000000000001');

select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select caption from public.latest_doodle_for_me()), 'Newer', 'before: the newest drawing');
select is(public.get_past_dates()->'dates'->0->>'caption', 'Our date', 'before: the date shows its memory');
select tests.setv('before', tests.history());
select ok(tests.v('before') like '%"doodles": 2%', 'before: the game counts both drawings');
select public.report('10000000-0000-0000-0000-000000000001','doodle','f0000000-0000-0000-0000-000000000002',null,null,null);
select public.report('10000000-0000-0000-0000-000000000002','memory','c0000000-0000-0000-0000-000000000001',null,null,null);
select public.report('10000000-0000-0000-0000-000000000003','letter','d0000000-0000-0000-0000-000000000001',null,null,null);
select is((select caption from public.latest_doodle_for_me()), 'Older', 'a reported drawing makes way for the one before it');
select is(public.get_past_dates()->'dates'->0->>'caption', null, 'the date no longer shows the reported memory');
select is(public.get_past_dates()->'dates'->0->>'title', 'Tea', 'but the date itself stays');
select ok(tests.history() like '%"doodles": 2%' and tests.history() like '%"letters": 1%' and tests.history() like '%"memories": 1%', 'since 0067 the history counts include reported items, so a report does not show');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.get_past_dates()->'dates'->0->>'caption', 'Our date', 'the sender still sees it');
select throws_ok($$select private.is_reported('memory','c0000000-0000-0000-0000-000000000001')$$, '42501', null, 'the sender cannot ask whether it was reported');
select * from finish();
rollback;
