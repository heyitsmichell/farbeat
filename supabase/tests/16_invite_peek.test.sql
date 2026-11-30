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
select plan(10);

select tests.mkuser(('00000000-0000-0000-0000-'||c)::uuid, 'u_'||c) from unnest(array['0000000000a1','0000000000a2','0000000000a3','0000000000a4']) c;

select tests.as_user('00000000-0000-0000-0000-0000000000a1');
select tests.setv('codeA', (select invite_code from public.create_invite()));
select throws_ok($$select * from public.peek_invite(tests.v('codeA'))$$, 'P0001', 'SELF_INVITE', 'own code: SELF_INVITE');

select tests.as_anon();
select throws_ok($$select * from public.peek_invite('ABC234')$$, '42501', null, 'anon is denied');

select tests.as_user('00000000-0000-0000-0000-0000000000a2');
select is((select inviter_name from public.peek_invite(lower(tests.v('codeA')))), 'u_0000000000a1', 'valid code (any case) returns the inviter name');
select cmp_ok((select expires_at from public.peek_invite(tests.v('codeA'))), '>', now(), 'valid code expires in the future');
select tests.as_admin();
select is((select count(*)::int from private.invite_attempts where user_id = '00000000-0000-0000-0000-0000000000a2'), 0, 'a good peek is not a failure');

-- expired: a row with a past expiry, and it counts as a failed attempt
update public.couples set invite_expires_at = now() - interval '1 hour' where created_by = '00000000-0000-0000-0000-0000000000a1';
select tests.as_user('00000000-0000-0000-0000-0000000000a2');
select cmp_ok((select expires_at from public.peek_invite(tests.v('codeA'))), '<', now(), 'expired code: INVITE_EXPIRED (past expires_at)');

-- unknown: no rows (INVITE_NOT_FOUND), logged
select is((select count(*)::int from public.peek_invite('ZZZZZZ')), 0, 'unknown code: INVITE_NOT_FOUND (no rows)');
select tests.as_admin();
select is((select count(*)::int from private.invite_attempts where user_id = '00000000-0000-0000-0000-0000000000a2'), 2, 'failed peeks are counted like failed joins');

-- three more misses, then the limiter trips even for a valid-looking code
select tests.as_user('00000000-0000-0000-0000-0000000000a2');
select count(*) from public.peek_invite('YYYYYY');
select count(*) from public.peek_invite('XXXXXX');
select count(*) from public.peek_invite('WWWWWW');
select throws_ok($$select * from public.peek_invite('ABC234')$$, 'P0001', 'RATE_LIMITED', 'peeks are rate limited with joins');
select throws_ok($$select public.join_couple_by_code(tests.v('codeA'))$$, 'P0001', 'RATE_LIMITED', 'the limiter is shared with join_couple_by_code');

select * from finish();
rollback;
