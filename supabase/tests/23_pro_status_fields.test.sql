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

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b']) c;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
update public.profiles set sleep_start = '00:00', sleep_end = '00:00' where id::text like '00000000-0000-0000-0000-%';

-- A pays, store is retrying the card
insert into public.user_entitlements (user_id, is_active, expires_at, product_id, store, period_type, in_grace_period)
values ('00000000-0000-0000-0000-00000000000a', true, now() + interval '5 days', 'couple_pro_annual', 'app_store', 'normal', true);
select private.recompute_couple_premium(tests.v('couple1')::uuid);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((public.get_pro_status()->>'in_grace')::boolean, true, 'fields: the payer sees in_grace');
select is((public.get_pro_status()->>'store'), 'app_store', 'fields: the payer sees the store');
select ok((public.get_pro_status()->>'grace_until') is not null, 'fields: the payer sees grace_until');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((public.get_pro_status()->>'in_grace')::boolean, false, 'fields: the partner never sees grace');

-- a gift to B that opens in 3 days: B sees it waiting, with no note
select tests.as_admin();
delete from public.user_entitlements;
select private.recompute_couple_premium(tests.v('couple1')::uuid);
insert into public.pro_gifts (from_user, to_user, note, opens_at, until, transaction_id, purchased_at)
values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'for our year', now() + interval '3 days', now() + interval '368 days', 'GIFT23', now());
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((public.get_pro_status()->>'gift'), null, 'fields: a waiting gift is invisible to its recipient');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((public.get_pro_status()->'gift'->>'opened')::boolean, false, 'fields: the buyer still sees the scheduled gift');
select tests.as_admin();
update public.pro_gifts set opens_at = now() - interval '1 minute' where transaction_id = 'GIFT23';
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((public.get_pro_status()->'gift'->>'note'), 'for our year', 'fields: an opened gift shows its note to the recipient');
select is((public.get_pro_status()->'gift'->>'from_name'), 'user_a', 'fields: the gift carries the giver name');

select * from finish();
rollback;
