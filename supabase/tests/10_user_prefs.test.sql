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
select plan(29);

-- fixtures: a+b paired (couple), c outsider. Everything is scoped to these users.
select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c']) c;
select tests.as_admin();
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);

-- owner a: set + read
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.set_my_prefs('{"look":"dusk","calm":false,"bedtime_look":true}'::jsonb)->>'look', 'dusk', 'a: set_my_prefs returns merged prefs');
select is((select prefs->>'calm' from public.user_prefs where user_id = '00000000-0000-0000-0000-00000000000a'), 'false', 'a: reads own prefs');
select lives_ok($$select public.set_my_prefs('{"look":"light","evil":"x","is_admin":true}'::jsonb)$$, 'a: unknown keys do not raise');
select ok(not ((select prefs from public.user_prefs where user_id = '00000000-0000-0000-0000-00000000000a') ? 'evil'), 'unknown key dropped');
select ok(not ((select prefs from public.user_prefs where user_id = '00000000-0000-0000-0000-00000000000a') ? 'is_admin'), 'second unknown key dropped');
select is((select prefs->>'calm' from public.user_prefs where user_id = '00000000-0000-0000-0000-00000000000a'), 'false', 'merge keeps earlier keys');
select is((select prefs->>'look' from public.user_prefs where user_id = '00000000-0000-0000-0000-00000000000a'), 'light', 'merge overwrites changed key');
select public.set_my_prefs('{"look":"neon","calm":"yes"}'::jsonb);
select is((select prefs->>'look' from public.user_prefs where user_id = '00000000-0000-0000-0000-00000000000a'), 'light', 'invalid look value dropped');
select is((select prefs->>'calm' from public.user_prefs where user_id = '00000000-0000-0000-0000-00000000000a'), 'false', 'invalid calm type dropped');
select public.set_my_prefs('{"calm":null}'::jsonb);
select ok(not ((select prefs from public.user_prefs where user_id = '00000000-0000-0000-0000-00000000000a') ? 'calm'), 'null removes a key');
select public.set_my_prefs('{"digest_seen_at":"2026-11-27"}'::jsonb);
select is((select prefs->>'digest_seen_at' from public.user_prefs where user_id = '00000000-0000-0000-0000-00000000000a'), '2026-11-27', 'digest_seen_at stored');
select public.set_my_prefs('{"digest_seen_at":"yesterday"}'::jsonb);
select is((select prefs->>'digest_seen_at' from public.user_prefs where user_id = '00000000-0000-0000-0000-00000000000a'), '2026-11-27', 'bad digest_seen_at dropped');
select public.set_my_prefs(jsonb_build_object('tips_dismissed', (select jsonb_agg('tip' || g) from generate_series(1, 25) g)));
select is((select jsonb_array_length(prefs->'tips_dismissed') from public.user_prefs where user_id = '00000000-0000-0000-0000-00000000000a'), 20, 'tips_dismissed capped at 20 items');
select throws_ok($$select public.set_my_prefs('[1,2]'::jsonb)$$, 'P0001', 'INVALID_PREFS', 'non-object payload rejected');
select throws_ok($$select public.set_my_prefs(jsonb_build_object('look', repeat('x', 5000)))$$, 'P0001', 'PREFS_TOO_LARGE', 'oversize payload rejected');
select throws_ok($$insert into public.user_prefs (user_id, prefs) values ('00000000-0000-0000-0000-00000000000a', '{}')$$, '42501', null, 'a: direct insert denied');
select throws_ok($$update public.user_prefs set prefs = '{"look":"light"}' where user_id = '00000000-0000-0000-0000-00000000000a'$$, '42501', null, 'a: direct update denied');

-- partner b cannot read a's prefs; profiles has no prefs column to leak through the partner policy
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.user_prefs where user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'partner: cannot read a prefs');
select lives_ok($$select public.set_my_prefs('{"look":"midnight"}'::jsonb)$$, 'b: sets own prefs');
select throws_ok($$select prefs from public.profiles$$, '42703', null, 'profiles exposes no prefs column');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from public.user_prefs), 1, 'a: sees only own row');
select is((select prefs->>'look' from public.user_prefs), 'light', 'a: own row untouched by b');

-- welcome back summary
select is(public.get_welcome_back()->>'partner_name', 'user_b', 'a: welcome-back names the partner');
select ok((public.get_welcome_back()->>'days')::int >= 1 and (public.get_welcome_back()->>'prefs_restored')::boolean, 'a: welcome-back days >= 1 and prefs_restored');

-- outsider c: no read of others, no couple summary
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.user_prefs), 0, 'outsider: sees no prefs rows');
select ok(public.get_welcome_back() is null, 'outsider: no couple, no welcome-back summary');

-- anon + privileges + size constraint
select tests.as_anon();
select throws_ok($$select public.set_my_prefs('{}'::jsonb)$$, '42501', null, 'anon: set_my_prefs denied');
select tests.as_admin();
select ok(has_function_privilege('authenticated', 'public.set_my_prefs(jsonb)', 'execute') and not has_function_privilege('anon', 'public.set_my_prefs(jsonb)', 'execute'), 'set_my_prefs: authenticated yes, anon no');
select throws_ok($$insert into public.user_prefs (user_id, prefs) values ('00000000-0000-0000-0000-00000000000c', jsonb_build_object('x', repeat('y', 5000)))$$, '23514', null, 'table check rejects oversize prefs');

select * from finish();
rollback;
