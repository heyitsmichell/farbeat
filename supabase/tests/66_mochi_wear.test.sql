-- Migration 20261230000074_mochi_wear.sql: one thing for your Mochi to wear (CONTRACT-mochi-accessories-2027-01-01).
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
create function tests.uid(n int) returns uuid language sql as $f$ select ('00000000-0000-0000-0066-' || lpad(n::text, 12, '0'))::uuid $f$;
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
-- put it on as user n; returns null when it worked, else the error message
create function tests.pick(n int, c text) returns text language plpgsql as $f$
declare e text;
begin
  perform tests.as_user(tests.uid(n));
  begin
    perform public.set_mochi_wear(c);
  exception when others then e := sqlerrm;
  end;
  perform tests.as_admin();
  return e;
end $f$;
create function tests.worn(n int) returns text language sql as $f$ select mochi_wear from public.profiles where id = tests.uid(n) $f$;
create function tests.sent(couple uuid) returns int language sql as $f$
  select count(*)::int from realtime.messages where topic = 'couple:' || couple and event = 'profile_changed' $f$;
create function tests.pro(couple uuid, on_ boolean) returns void language sql as $f$
  update public.couples set is_premium = on_, subscription_expires_at = null where id = couple $f$;
grant execute on all functions in schema tests to public;

select extensions.plan(37);
-- 1 and 2 a couple, 3 alone, 4 for the limit, 5 without a profile row, 6 a stranger
insert into auth.users (id, email) select tests.uid(n), 'u' || n || '@s66.test' from generate_series(1, 6) n;
create temp table couple as select tests.pair(1, 2) as id;
grant select on couple to public;
select tests.pro((select id from couple), false);

-- free: nothing and the scarf
select extensions.is(tests.worn(1), null, 'nobody wears anything at first');
select extensions.is(tests.pick(1, 'scarf'), null, 'the scarf is free');
select extensions.is(tests.worn(1), 'scarf', 'it is on my profile');
select extensions.is(tests.worn(2), null, 'my partner is not touched');
select extensions.is(tests.sent((select id from couple)), 1, 'the partner’s app is told (profile_changed)');
select tests.as_user(tests.uid(2));
select extensions.is((select mochi_wear from public.profiles where id = tests.uid(1)), 'scarf', 'the partner can read it');
select tests.as_user(tests.uid(6));
select extensions.is((select count(*)::int from public.profiles where id = tests.uid(1)), 0, 'a stranger can’t');
select tests.as_admin();
select extensions.is(tests.pick(1, 'scarf'), null, 'the same item again is fine');
select extensions.is(tests.sent((select id from couple)), 1, 'and sends nothing new');
select extensions.is((select count(*)::int from private.mochi_wear_changes where user_id = tests.uid(1)), 1, 'and is not counted');

-- without Pro
select extensions.is(tests.pick(1, 'bow'), 'PRO_REQUIRED', 'the bow needs Pro');
select extensions.is(tests.pick(1, 'flower'), 'PRO_REQUIRED', 'the flower needs Pro');
select extensions.is(tests.pick(1, 'luggage_tag'), 'PRO_REQUIRED', 'the luggage tag needs Pro');
select extensions.is(tests.worn(1), 'scarf', 'a refusal leaves what was on');
select extensions.is((select count(*)::int from private.mochi_wear_changes where user_id = tests.uid(1)), 1, 'and is not counted');

-- with Pro, for both
select tests.pro((select id from couple), true);
select extensions.is(tests.pick(1, 'bow'), null, 'with Pro: the bow');
select extensions.is(tests.pick(1, 'flower'), null, 'the flower');
select extensions.is(tests.pick(2, 'luggage_tag'), null, 'and my partner the luggage tag');
select extensions.is(tests.worn(1) || ',' || tests.worn(2), 'flower,luggage_tag', 'each wears their own');

-- Pro ends
select tests.pro((select id from couple), false);
select extensions.is(tests.worn(1), 'flower', 'Pro ended: what is on stays on');
select extensions.is(tests.pick(1, 'flower'), null, 'tapping it again is fine');
select extensions.is(tests.pick(1, 'bow'), 'PRO_REQUIRED', 'another Pro item needs Pro again');
select extensions.is(tests.pick(1, 'scarf'), null, 'changing to the scarf is fine');
select extensions.is(tests.pick(2, null), null, 'taking it off is fine');
select extensions.is(tests.worn(2), null, 'and it is off');

-- refusals
select extensions.is(tests.pick(1, 'hat'), 'INVALID_ITEM', 'an unknown item is refused');
select extensions.is(tests.pick(1, 'Scarf'), 'INVALID_ITEM', 'keys are exact');
select extensions.is(tests.pick(3, 'scarf'), null, 'someone without a partner can wear the scarf');
select extensions.is(tests.pick(3, 'bow'), 'PRO_REQUIRED', 'but no Pro item: Pro belongs to a couple');
delete from public.profiles where id = tests.uid(5);
select extensions.is(tests.pick(5, 'scarf'), 'NO_PROFILE', 'no profile row: says so instead of seeming to save');
select tests.as_user(tests.uid(3));
select extensions.throws_ok($$ update public.profiles set mochi_wear = 'bow' where id = '00000000-0000-0000-0066-000000000003' $$,
  '42501', null, 'not even the owner may write the column directly');
select tests.as_admin();

-- the limit: 20 changes in 24 hours, its own count
select extensions.ok(pg_get_functiondef('public.set_mochi_wear(text)'::regprocedure) ~* 'where id = uid for update', 'my row is locked before the limit is counted');
select extensions.is((select string_agg(coalesce(tests.pick(4, case when n % 2 = 1 then 'scarf' end), 'ok'), ',') from generate_series(1, 20) n) ~ '^(ok,){19}ok$', true, '20 changes are fine');
select extensions.is(tests.pick(4, 'scarf'), 'RATE_LIMITED', 'the 21st in a day is refused');
select extensions.is((select count(*)::int from private.mochi_colour_changes where user_id = tests.uid(4)), 0, 'and colours have their own count');

-- who may call it
select extensions.ok(not has_function_privilege('anon', 'public.set_mochi_wear(text)', 'execute'), 'not without signing in');
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
select extensions.throws_ok($$ select public.set_mochi_wear('scarf') $$, 'P0001', 'UNAUTHENTICATED', 'nobody signed in: refused');
select * from extensions.finish();
rollback;
