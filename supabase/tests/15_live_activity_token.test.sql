-- Live Activity token RPC (migration 20261129000018)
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
select tests.mkuser('00000000-0000-0000-0015-0000000000a1', 'la_a');
select tests.mkuser('00000000-0000-0000-0015-0000000000b1', 'la_b');
select tests.mkuser('00000000-0000-0000-0015-0000000000c1', 'la_c');

select tests.as_user('00000000-0000-0000-0015-0000000000a1');
select public.register_push_token('ExponentPushToken[la15a]', 'ios');
select public.register_push_token('ExponentPushToken[la15a2]', 'ios');
select tests.as_user('00000000-0000-0000-0015-0000000000b1');
select public.register_push_token('ExponentPushToken[la15b]', 'ios');

select tests.as_user('00000000-0000-0000-0015-0000000000a1');
select is(public.set_live_activity_token(repeat('ab', 40)), true, 'own rows updated: returns true');
reset role;
select is((select count(*)::int from public.push_tokens where user_id = '00000000-0000-0000-0015-0000000000a1'
            and live_activity_push_to_start_token = repeat('ab', 40)), 1, 'since 0068 one device row carries the token');
select is((select count(*)::int from public.push_tokens where user_id = '00000000-0000-0000-0015-0000000000b1'
            and live_activity_push_to_start_token is not null), 0, 'other users rows untouched');

select tests.as_user('00000000-0000-0000-0015-0000000000c1');
select is(public.set_live_activity_token(repeat('cd', 40)), false, 'no push_tokens row: nothing stored, returns false');
select throws_ok($$select public.set_live_activity_token('short')$$, 'P0001', 'INVALID_TOKEN', 'too short is rejected');
select throws_ok($$select public.set_live_activity_token(repeat('zz', 40))$$, 'P0001', 'INVALID_TOKEN', 'non-hex is rejected');

reset role;
set local role anon;
select throws_ok($$select public.set_live_activity_token(repeat('ab', 40))$$, '42501', null, 'anon is denied');
reset role;
select is((select count(*)::int from public.push_tokens where live_activity_push_to_start_token = repeat('cd', 40)), 0, 'rejected calls stored nothing');

select * from finish();
rollback;
