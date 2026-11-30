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
create function tests.as_admin() returns void language plpgsql as $f$
begin execute 'reset role'; end $f$;
create function tests.mkuser(p_id uuid, p_name text) returns void language plpgsql as $f$
begin
  insert into auth.users (id, email) values (p_id, p_name || '@example.test');
  update public.profiles set display_name = p_name where id = p_id;
end $f$;
select plan(9);

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c']) c;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();

-- free couple: Pro required to add
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok(format($$select public.add_memory('c0000000-0000-0000-0000-000000000001', %L, 'hi', null)$$, tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/m1.jpg'), 'P0001', 'PRO_REQUIRED', 'add needs Pro');
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);

select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.add_memory('c0000000-0000-0000-0000-000000000001', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/m1.jpg', '  Our walk  ', '2026-11-03'), 'c0000000-0000-0000-0000-000000000001'::uuid, 'add returns the client id');
select is((select caption || '|' || milestone_date::text from public.memories where id = 'c0000000-0000-0000-0000-000000000001'), 'Our walk|2026-11-03', 'caption trimmed, date stored');
select is(public.add_memory('c0000000-0000-0000-0000-000000000001', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/m1.jpg', 'x', null), 'c0000000-0000-0000-0000-000000000001'::uuid, 'replay is a no-op');
select throws_ok(format($$select public.add_memory('c0000000-0000-0000-0000-000000000002', %L, null, null)$$, tests.v('couple1') || '/00000000-0000-0000-0000-00000000000b/m1.jpg'), 'P0001', 'INVALID_PATH', 'path must be in my own folder');

select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.memories where id = 'c0000000-0000-0000-0000-000000000001'), 1, 'partner reads it');
select throws_ok($$select public.delete_memory('c0000000-0000-0000-0000-000000000001')$$, 'P0001', 'MEMORY_NOT_FOUND', 'partner cannot delete');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.edit_memory('c0000000-0000-0000-0000-000000000001', 'Edited', null)$$, 'author edits');
select is(public.delete_memory('c0000000-0000-0000-0000-000000000001'), tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/m1.jpg', 'author deletes and gets the path');

select * from finish();
rollback;
