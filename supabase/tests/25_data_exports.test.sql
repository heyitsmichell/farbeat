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

select plan(8);
select tests.mkuser('00000000-0000-0000-0000-0000000000a1', 'Ana');
select tests.mkuser('00000000-0000-0000-0000-0000000000b1', 'Ben');

select tests.as_user('00000000-0000-0000-0000-0000000000a1');
select tests.setv('a_id', (select id::text from public.request_data_export()));
select is((select status from public.data_exports where id = tests.v('a_id')::uuid), 'pending', 'request creates a pending row');
select throws_ok($$select public.request_data_export()$$, 'P0001', 'EXPORT_RATE_LIMITED', 'second pending request is blocked');

select tests.as_user('00000000-0000-0000-0000-0000000000b1');
select is((select count(*)::int from public.data_exports), 0, 'other user sees no rows');
select throws_ok(format($$select public.cancel_data_export(%L)$$, tests.v('a_id')), 'P0001', 'EXPORT_NOT_FOUND', 'cannot cancel someone else''s request');
select throws_ok($$insert into public.data_exports (user_id) values ('00000000-0000-0000-0000-0000000000b1')$$, '42501', null, 'no client insert');

select tests.as_user('00000000-0000-0000-0000-0000000000a1');
select is((select status from public.cancel_data_export(tests.v('a_id')::uuid)), 'cancelled', 'own pending request can be cancelled');
select tests.as_admin();
insert into public.data_exports (user_id, status, ready_at) values ('00000000-0000-0000-0000-0000000000a1', 'ready', now());
select tests.as_user('00000000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.request_data_export()$$, 'P0001', 'EXPORT_RATE_LIMITED', 'one ready export per 24 hours');

select tests.as_anon();
select throws_ok($$select public.request_data_export()$$, '42501', null, 'anon denied');
select * from finish();
rollback;
