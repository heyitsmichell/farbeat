-- Migration 20261228000069_google_link_guard.sql (R2-C-11 on the server). Since 0070 a proof alone is not enough: see 62.
begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
create function tests.uid(n int) returns uuid language sql as $f$ select ('00000000-0000-0000-0061-' || lpad(n::text, 12, '0'))::uuid $f$;
create function tests.person(n int, p_confirmed boolean default true) returns void language sql as $f$
  insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (tests.uid(n), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p' || n || '@link.test',
    case when p_confirmed then now() end, now(), now()) $f$;
create function tests.add(n int, p_provider text, p_email text, p_verified boolean default true) returns void language sql as $f$
  insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
  values (p_provider || n || p_email, tests.uid(n), jsonb_build_object('sub', p_provider || n || p_email, 'email', p_email, 'email_verified', p_verified),
    p_provider, now(), now()) $f$;
create function tests.proof(n int, p_method text, p_age interval) returns void language plpgsql as $f$
declare s uuid := gen_random_uuid();
begin
  insert into auth.sessions (id, user_id, created_at, updated_at) values (s, tests.uid(n), now() - p_age, now());
  insert into auth.mfa_amr_claims (id, session_id, authentication_method, created_at, updated_at)
  values (gen_random_uuid(), s, p_method, now() - p_age, now());
end $f$;

select extensions.plan(13);
select tests.person(n) from generate_series(1, 9) n;
select tests.person(10, false);
select tests.add(n, 'email', 'p' || n || '@link.test') from generate_series(1, 8) n;
select tests.add(10, 'email', 'p10@link.test');

select extensions.throws_ok($$select tests.add(1, 'google', 'other@link.test')$$, 'P0001', 'CONFIRM_FIRST', 'no proof: another Google account is refused');
select extensions.throws_ok($$select tests.add(1, 'apple', 'other@link.test')$$, 'P0001', 'CONFIRM_FIRST', 'Apple too');
select tests.proof(2, 'otp', '1 minute');
select extensions.throws_ok($$select tests.add(2, 'google', 'other2@link.test')$$, 'P0001', 'CONFIRM_FIRST', 'a fresh email code alone is not enough');
select tests.proof(3, 'password', '9 minutes');
select extensions.throws_ok($$select tests.add(3, 'google', 'other3@link.test')$$, 'P0001', 'CONFIRM_FIRST', 'a fresh password alone is not enough');
select tests.proof(4, 'otp', '11 minutes');
select extensions.throws_ok($$select tests.add(4, 'google', 'other4@link.test')$$, 'P0001', 'CONFIRM_FIRST', 'a code 11 minutes ago is too old');
select tests.proof(5, 'oauth', '1 minute');
select extensions.throws_ok($$select tests.add(5, 'google', 'other5@link.test')$$, 'P0001', 'CONFIRM_FIRST', 'a Google sign-in is no proof');
select extensions.throws_ok($$select tests.add(6, 'google', 'other6@link.test')$$, 'P0001', 'CONFIRM_FIRST', 'someone else’s fresh proof does not count');
select extensions.lives_ok($$select tests.add(7, 'google', 'P7@link.test')$$, 'the account’s own address needs no proof');
select extensions.throws_ok($$select tests.add(8, 'google', 'p8@link.test', false)$$, 'P0001', 'CONFIRM_FIRST', 'own address, but Google did not check it');
select extensions.throws_ok($$select tests.add(10, 'google', 'p10@link.test')$$, 'P0001', 'CONFIRM_FIRST', 'own address, but never confirmed here');
select extensions.lives_ok($$select tests.add(9, 'google', 'p9@link.test')$$, 'a new account by Google works');
select extensions.lives_ok($$select tests.add(9, 'email', 'p9@link.test')$$, 'an email sign-in is never stopped here');
select extensions.ok(not has_function_privilege('authenticated', 'private.guard_new_identity()', 'execute'), 'the app cannot call it');
select * from extensions.finish();
rollback;
