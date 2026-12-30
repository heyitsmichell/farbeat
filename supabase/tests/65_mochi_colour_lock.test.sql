-- Migration 20261230000073_mochi_colour_lock.sql: set_mochi_colour locks my profile row and says NO_PROFILE (QA-P2-373).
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
create function tests.uid(n int) returns uuid language sql as $f$ select ('00000000-0000-0000-0065-' || lpad(n::text, 12, '0'))::uuid $f$;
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
grant execute on all functions in schema tests to public;

select extensions.plan(7);
insert into auth.users (id, email) select tests.uid(n), 'u' || n || '@s65.test' from generate_series(1, 2) n;

select extensions.ok(pg_get_functiondef('public.set_mochi_colour(text)'::regprocedure) ~* 'where id = uid for update',
  'my profile row is locked before the limit is counted');
select extensions.is(tests.pick(1, 'mint'), null, 'a pick still saves');
select extensions.is((select mochi_colour from public.profiles where id = tests.uid(1)), 'mint', 'and is on my profile');
select extensions.is(tests.pick(1, 'mint'), null, 'the same pick again is still fine');
select extensions.is((select count(*)::int from private.mochi_colour_changes where user_id = tests.uid(1)), 1, 'and still not counted');
delete from public.profiles where id = tests.uid(2);
select extensions.is(tests.pick(2, 'sky'), 'NO_PROFILE', 'no profile row: says so instead of seeming to save');
select extensions.is((select count(*)::int from private.mochi_colour_changes where user_id = tests.uid(2)), 0, 'and counts nothing');
select * from extensions.finish();
rollback;
