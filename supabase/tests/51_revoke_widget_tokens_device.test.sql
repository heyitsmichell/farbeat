-- Signing out on one phone revokes only its widget token (migration 20261226000059_revoke_widget_tokens_device.sql).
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
create function tests.as_anon() returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
end $f$;
create function tests.as_admin() returns void language plpgsql as $f$
begin execute 'reset role'; end $f$;
-- live (not revoked) devices of one test user
create function tests.live(p_u uuid) returns text language sql as $f$
  select coalesce(string_agg(device_id, ',' order by device_id), '') from private.widget_tokens where user_id = p_u and revoked_at is null
$f$;

select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0051-00000000000a', 'w51a@example.test'),
  ('00000000-0000-0000-0051-00000000000b', 'w51b@example.test');
select tests.as_user('00000000-0000-0000-0051-00000000000b');
select public.mint_widget_token('device-1');
select tests.as_user('00000000-0000-0000-0051-00000000000a');
select public.mint_widget_token('device-1');
select public.mint_widget_token('device-2');

select public.revoke_widget_tokens('device-1');
select tests.as_admin();
select is(tests.live('00000000-0000-0000-0051-00000000000a'), 'device-2', 'with a device id only that token is revoked');
select is(tests.live('00000000-0000-0000-0051-00000000000b'), 'device-1', 'another user with the same device id keeps the token');

select tests.as_user('00000000-0000-0000-0051-00000000000a');
select public.mint_widget_token('device-1');
select public.revoke_widget_tokens();
select tests.as_admin();
select is(tests.live('00000000-0000-0000-0051-00000000000a'), '', 'without a device id all are revoked');
select is(tests.live('00000000-0000-0000-0051-00000000000b'), 'device-1', 'another user is not touched');

select tests.as_anon();
select throws_ok($$select public.revoke_widget_tokens()$$, '42501', null, 'anon cannot run it');
select tests.as_admin();
select ok(not has_function_privilege('anon', 'public.revoke_widget_tokens(text)', 'execute'), 'anon has no execute');
select ok(has_function_privilege('authenticated', 'public.revoke_widget_tokens(text)', 'execute'), 'authenticated has execute');
select is((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname = 'revoke_widget_tokens'), 1, 'exactly one function of that name');

-- the last push token going (sign-out, expired address) leaves the widgets of the other phones alone
select tests.as_user('00000000-0000-0000-0051-00000000000a');
select public.mint_widget_token('device-2');
select tests.as_admin();
insert into public.push_tokens (user_id, token, platform) values ('00000000-0000-0000-0051-00000000000a', 'ExponentPushToken[w51]', 'ios');
delete from public.push_tokens where user_id = '00000000-0000-0000-0051-00000000000a';
select is((select count(*)::int from public.push_tokens where user_id = '00000000-0000-0000-0051-00000000000a'), 0, 'no push token left');
select is(tests.live('00000000-0000-0000-0051-00000000000a'), 'device-2', 'widget token stays when the last push token goes');
-- leaving the couple still revokes all, and deleting the account removes the rows
insert into public.couples (id, status) values ('00000000-0000-0000-0051-0000000000c1', 'active');
insert into public.couple_members (couple_id, user_id, role) values ('00000000-0000-0000-0051-0000000000c1', '00000000-0000-0000-0051-00000000000a', 'owner');
update public.couple_members set left_at = now() where user_id = '00000000-0000-0000-0051-00000000000a';
select is(tests.live('00000000-0000-0000-0051-00000000000a'), '', 'unpairing revokes all');
delete from auth.users where id = '00000000-0000-0000-0051-00000000000b';
select is((select count(*)::int from private.widget_tokens where user_id = '00000000-0000-0000-0051-00000000000b'), 0, 'deleting the account removes the tokens');

select * from finish();
rollback;
