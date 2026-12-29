-- Migration 20261228000071_add_email_way.sql: a password for someone who came with Google.
begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
create function tests.uid(n int) returns uuid language sql as $f$ select ('00000000-0000-0000-0063-' || lpad(n::text, 12, '0'))::uuid $f$;
create function tests.ask(n int) returns boolean language plpgsql as $f$
declare r boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', tests.uid(n), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', tests.uid(n)::text, true);
  execute 'set local role authenticated';
  r := public.add_email_way();
  execute 'reset role';
  return r;
end $f$;
create function tests.ways(n int) returns text language sql as $f$ select string_agg(provider, ',' order by provider) from auth.identities where user_id = tests.uid(n) $f$;
grant execute on all functions in schema tests to public;

select extensions.plan(13);
-- 1 Google + password, 2 Google only, 3 email, 4 password but address never confirmed, 5 empty password as the sign-in server writes it
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, encrypted_password, created_at, updated_at) values
  (tests.uid(1), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'one@way.test', now(), 'hash', now(), now()),
  (tests.uid(2), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'two@way.test', now(), null, now(), now()),
  (tests.uid(3), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'three@way.test', now(), 'hash', now(), now()),
  (tests.uid(4), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'four@way.test', null, 'hash', now(), now()),
  (tests.uid(5), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'five@way.test', now(), '', now(), now());
insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
  select case when n = 3 then tests.uid(3)::text else 'way-g' || n end, tests.uid(n), '{}', case when n = 3 then 'email' else 'google' end, now(), now()
  from generate_series(1, 5) n;

select extensions.is(tests.ask(1), true, 'a password is set: added');
select extensions.is(tests.ways(1), 'email,google', 'both ways are listed');
select extensions.is((select identity_data ->> 'email' from auth.identities where user_id = tests.uid(1) and provider = 'email'), 'one@way.test', 'with the account’s own address');
select extensions.is((select provider_id from auth.identities where user_id = tests.uid(1) and provider = 'email'), tests.uid(1)::text, 'under the person’s own id');
select extensions.is(tests.ask(1), true, 'again: still yes');
select extensions.is(tests.ways(1), 'email,google', 'and nothing doubled');
select extensions.is(tests.ask(2), false, 'no password: no');
select extensions.is(tests.ask(5), false, 'an empty password is no password');
select extensions.is(tests.ask(3), true, 'an email account: yes, nothing to do');
select extensions.is(tests.ask(4), false, 'an address that was never confirmed: no');
select extensions.is(coalesce(tests.ways(2), '') || '|' || tests.ways(3) || '|' || tests.ways(4) || '|' || tests.ways(5), 'google|email|google|google', 'nobody else changed');
select extensions.ok(not has_function_privilege('anon', 'public.add_email_way()', 'execute'), 'not without signing in');
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
select extensions.throws_ok('select public.add_email_way()', 'P0001', 'UNAUTHENTICATED', 'nobody signed in: refused');
select * from extensions.finish();
rollback;
