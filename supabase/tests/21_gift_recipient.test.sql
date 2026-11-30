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
select plan(6);

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c','d']) c;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
update public.profiles set sleep_start = '00:00', sleep_end = '00:00' where id::text like '00000000-0000-0000-0000-%';

-- A gives a year to B
select public.svc_apply_gift('00000000-0000-0000-0000-00000000000a', 'GIFT21', now());
select is((select to_user from public.pro_gifts where transaction_id = 'GIFT21'), '00000000-0000-0000-0000-00000000000b'::uuid, 'gift: recipient is the giver''s partner at purchase');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((public.get_pro_status()->>'source'), 'gift', 'gift: B is covered while paired with A');

-- A and B part ways. B pairs with C; A pairs with D.
select public.unpair_couple();
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select tests.setv('couple2', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select tests.setv('couple3', public.join_couple_by_code(tests.v('code'))::text);

select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((public.get_pro_status()->>'pro')::boolean, true, 'gift: B''s new couple with C is Pro through the gift');
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select is((public.get_pro_status()->>'pro')::boolean, false, 'gift: the giver''s new couple with D is not Pro through that gift');

-- legacy gift (no recipient) still follows the giver
select tests.as_admin();
update public.pro_gifts set to_user = null where transaction_id = 'GIFT21';
select private.recompute_couple_premium(tests.v('couple2')::uuid);
select private.recompute_couple_premium(tests.v('couple3')::uuid);
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select is((public.get_pro_status()->>'pro')::boolean, true, 'gift: a legacy gift with no recipient follows the giver');

-- an expired gift counts for nobody
select tests.as_admin();
update public.pro_gifts set until = now() - interval '1 day' where transaction_id = 'GIFT21';
select private.recompute_couple_premium(tests.v('couple2')::uuid);
select private.recompute_couple_premium(tests.v('couple3')::uuid);
select is((select count(*)::int from public.couples where id in (tests.v('couple2')::uuid, tests.v('couple3')::uuid) and is_premium), 0, 'gift: an expired gift covers nobody');

select * from finish();
rollback;
