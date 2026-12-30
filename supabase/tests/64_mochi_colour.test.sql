-- Migration 20261230000072_mochi_colour.sql: each person picks their own Mochi colour (CONTRACT-mochi-colours-2026-12-30).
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
create function tests.as_admin() returns void language plpgsql as $f$
begin execute 'reset role'; end $f$;
create function tests.uid(n int) returns uuid language sql as $f$ select ('00000000-0000-0000-0064-' || lpad(n::text, 12, '0'))::uuid $f$;
create function tests.pair(a int, b int) returns uuid language plpgsql as $f$
declare v_code text; v_couple uuid;
begin
  perform tests.as_user(tests.uid(a));
  select invite_code into v_code from public.create_invite();
  perform tests.as_user(tests.uid(b));
  v_couple := public.join_couple_by_code(v_code);
  perform tests.as_admin();
  return v_couple;
end $f$;
-- set my colour as user n; returns null when it worked, else the error message
create function tests.pick(n int, c text) returns text language plpgsql as $f$
declare e text;
begin
  perform tests.as_user(tests.uid(n));
  begin
    perform public.set_mochi_colour(c);
  exception when others then e := sqlerrm;
  end;
  perform tests.as_admin();
  return e;
end $f$;
create function tests.colour(n int) returns text language sql as $f$ select mochi_colour from public.profiles where id = tests.uid(n) $f$;
create function tests.sent(couple uuid) returns int language sql as $f$
  select count(*)::int from realtime.messages where topic = 'couple:' || couple and event = 'profile_changed' $f$;
grant execute on all functions in schema tests to public;

select extensions.plan(20);
-- 1 and 2 a couple, 3 alone, 4 for the limit
insert into auth.users (id, email) select tests.uid(n), 'u' || n || '@s64.test' from generate_series(1, 4) n;
create temp table couple as select tests.pair(1, 2) as id;
grant select on couple to public;

-- defaults and picks
select extensions.is(tests.colour(1), null, 'nobody has picked at first');
select extensions.is(tests.pick(1, 'mint'), null, 'one of the six: saved');
select extensions.is(tests.colour(1), 'mint', 'it is on my profile');
select extensions.is(tests.colour(2), null, 'my partner is not touched');
select extensions.is(tests.sent((select id from couple)), 1, 'the partner’s app is told (profile_changed)');
select extensions.is(tests.pick(2, 'mint'), null, 'the partner may pick the same colour');
select extensions.is(tests.pick(1, 'mint'), null, 'picking the same colour again is fine');
select extensions.is(tests.sent((select id from couple)), 2, 'and sends nothing new');
select extensions.is(tests.pick(1, null), null, 'null clears my pick');
select extensions.is(tests.colour(1), null, 'back to the default');

-- refusals
select extensions.is(tests.pick(1, 'lavender'), 'INVALID_COLOR', 'purple means nobody: refused');
select extensions.is(tests.pick(1, 'Mint'), 'INVALID_COLOR', 'keys are exact');
select extensions.is(tests.pick(3, 'peach'), null, 'someone without a partner can pick too');
select extensions.is(tests.colour(3), 'peach', 'and it is saved');
select tests.as_user(tests.uid(3));
select extensions.throws_ok($$ update public.profiles set mochi_colour = 'cloud' where id = '00000000-0000-0000-0064-000000000003' $$,
  '42501', null, 'not even the owner may write the column directly');
select tests.as_admin();

-- the limit: 20 changes in 24 hours
select extensions.is((select string_agg(coalesce(tests.pick(4, case when n % 2 = 0 then 'sky' else 'peach' end), 'ok'), ',') from generate_series(1, 20) n) ~ '^(ok,){19}ok$', true, '20 changes are fine');
select extensions.is(tests.pick(4, 'cloud'), 'RATE_LIMITED', 'the 21st in a day is refused');
select extensions.is(tests.colour(4), 'sky', 'and changes nothing');

-- who may call it
select extensions.ok(not has_function_privilege('anon', 'public.set_mochi_colour(text)', 'execute'), 'not without signing in');
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
select extensions.throws_ok($$ select public.set_mochi_colour('mint') $$, 'P0001', 'UNAUTHENTICATED', 'nobody signed in: refused');
select * from extensions.finish();
rollback;
