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
select plan(7);

select tests.mkuser(('00000000-0000-0000-0000-0000000017'||c)::uuid, 'user_'||c) from unnest(array['0a','0b','0c']) c;
select tests.as_user('00000000-0000-0000-0000-00000000170a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000170b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);

-- not ended yet
select tests.as_user('00000000-0000-0000-0000-00000000170a');
select is((select count(*)::int from public.get_my_ended_couple()), 0, 'no ended couple while paired');

select public.unpair_couple();
select tests.as_admin();
select is((select archived_by from public.couples where id = tests.v('couple1')::uuid), '00000000-0000-0000-0000-00000000170a'::uuid, 'archived_by is the person who unpaired');

select tests.as_user('00000000-0000-0000-0000-00000000170b');
select is((select left_by_me from public.get_my_ended_couple()), false, 'B: did not leave');
select is((select partner_name from public.get_my_ended_couple()), 'user_0a', 'B sees A name');
select tests.as_user('00000000-0000-0000-0000-00000000170a');
select is((select left_by_me from public.get_my_ended_couple()), true, 'A: left_by_me');

-- B pairs again with C: nothing ended is shown
select tests.as_user('00000000-0000-0000-0000-00000000170b');
select tests.setv('code2', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000170c');
select public.join_couple_by_code(tests.v('code2'));
select tests.as_user('00000000-0000-0000-0000-00000000170b');
select is((select count(*)::int from public.get_my_ended_couple()), 0, 'none once re-paired');

select tests.as_anon();
select throws_ok($$select * from public.get_my_ended_couple()$$, '42501', null, 'anon denied');
select tests.as_admin();
select * from finish();
rollback;
