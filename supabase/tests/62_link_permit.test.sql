-- Migration 20261228000070_link_permit.sql (QA-P2-352): the phone that connects needs its own proof.
begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
create function tests.uid(n int) returns uuid language sql as $f$ select ('00000000-0000-0000-0062-' || lpad(n::text, 12, '0'))::uuid $f$;
create function tests.sid(n int) returns uuid language sql as $f$ select ('62000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $f$;
create function tests.session(p_user int, p_session int, p_method text, p_age interval) returns void language plpgsql as $f$
begin
  insert into auth.sessions (id, user_id, created_at, updated_at) values (tests.sid(p_session), tests.uid(p_user), now() - p_age, now());
  insert into auth.mfa_amr_claims (id, session_id, authentication_method, created_at, updated_at)
  values (gen_random_uuid(), tests.sid(p_session), p_method, now() - p_age, now());
end $f$;
-- the app on one phone asks for a permit
create function tests.allow(p_user int, p_session int, p_sub text, p_provider text default 'google') returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', tests.uid(p_user), 'role', 'authenticated',
    'session_id', case when p_session is null then '' else tests.sid(p_session)::text end)::text, true);
  perform set_config('request.jwt.claim.sub', tests.uid(p_user)::text, true);
  execute 'set local role authenticated';
  perform public.allow_link(p_provider, p_sub);
  execute 'reset role';
end $f$;
-- the sign-in server adds the account
create function tests.add(p_user int, p_sub text, p_provider text default 'google') returns void language sql as $f$
  insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
  values (p_sub, tests.uid(p_user), jsonb_build_object('sub', p_sub, 'email', p_sub || '@other.test', 'email_verified', true), p_provider, now(), now()) $f$;
grant execute on all functions in schema tests to public;

select extensions.plan(20);
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  select tests.uid(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p' || n || '@permit.test', now(), now(), now() from generate_series(1, 3) n;
insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
  select tests.uid(n)::text, tests.uid(n), jsonb_build_object('sub', tests.uid(n)), 'email', now(), now() from generate_series(1, 3) n;
select tests.session(1, 11, 'otp', '1 minute');       -- the owner's phone
select tests.session(1, 12, 'password', '3 days');    -- another phone, signed in long ago
select tests.session(1, 13, 'oauth', '1 minute');     -- a Google sign-in
select tests.session(1, 14, 'password', '9 minutes');
select tests.session(1, 15, 'otp', '11 minutes');
select tests.session(2, 21, 'otp', '1 minute');

select extensions.throws_ok($$select tests.allow(1, 12, 'g1')$$, 'P0001', 'CONFIRM_FIRST', 'the other phone gets no permit from the owner’s code');
select extensions.throws_ok($$select tests.add(1, 'g1')$$, 'P0001', 'CONFIRM_FIRST', 'and cannot connect');
select extensions.throws_ok($$select tests.allow(1, 13, 'g1')$$, 'P0001', 'CONFIRM_FIRST', 'a Google sign-in is no proof');
select extensions.throws_ok($$select tests.allow(1, 15, 'g1')$$, 'P0001', 'CONFIRM_FIRST', 'a code 11 minutes ago is too old');
select extensions.throws_ok($$select tests.allow(1, 21, 'g1')$$, 'P0001', 'CONFIRM_FIRST', 'someone else’s sign-in does not count');
select extensions.throws_ok($$select tests.allow(1, null, 'g1')$$, 'P0001', 'CONFIRM_FIRST', 'no sign-in named, no permit');
select extensions.throws_ok($$select tests.allow(1, 11, 'g1', 'email')$$, 'P0001', 'INVALID_ARGS', 'only Google and Apple');
select extensions.throws_ok($$select tests.allow(1, 11, '')$$, 'P0001', 'INVALID_ARGS', 'an account must be named');
select extensions.lives_ok($$select tests.allow(1, 11, 'g1')$$, 'the phone with the fresh code gets a permit');
select extensions.throws_ok($$select tests.add(1, 'thief')$$, 'P0001', 'CONFIRM_FIRST', 'not for another Google account');
select extensions.throws_ok($$select tests.add(1, 'g1', 'apple')$$, 'P0001', 'CONFIRM_FIRST', 'not for another provider');
select extensions.throws_ok($$select tests.add(2, 'g1')$$, 'P0001', 'CONFIRM_FIRST', 'not for another person');
select extensions.lives_ok($$select tests.add(1, 'g1')$$, 'the picked account is connected');
select extensions.is((select count(*)::int from private.link_permits where user_id = tests.uid(1)), 0, 'the permit is used up');
delete from auth.identities where user_id = tests.uid(1) and provider = 'google';
select extensions.throws_ok($$select tests.add(1, 'g1')$$, 'P0001', 'CONFIRM_FIRST', 'and works only once');
select extensions.lives_ok($$select tests.allow(1, 14, 'g2')$$, 'a password 9 minutes ago is enough');
update private.link_permits set created_at = now() - interval '61 seconds';
select extensions.throws_ok($$select tests.add(1, 'g2')$$, 'P0001', 'CONFIRM_FIRST', 'a permit ends after a minute');
select tests.allow(1, 11, 'g3');
delete from auth.users where id = tests.uid(1);
select extensions.is((select count(*)::int from private.link_permits where user_id = tests.uid(1)), 0, 'deleting the account deletes the permit');
select extensions.ok(not has_function_privilege('anon', 'public.allow_link(text, text)', 'execute'), 'not without signing in');
select extensions.ok(not has_table_privilege('authenticated', 'private.link_permits', 'select, insert, update, delete'), 'the app cannot write permits');
select * from extensions.finish();
rollback;
