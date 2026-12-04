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

-- never had Pro
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((public.get_pro_status()->>'last_expired_at'), null, 'lapsed: never-Pro couple has no last_expired_at');

-- A's subscription lapsed 3 days ago
select tests.as_admin();
insert into public.user_entitlements (user_id, is_active, expires_at, product_id, store, period_type)
values ('00000000-0000-0000-0000-00000000000a', false, now() - interval '3 days', 'couple_pro_annual', 'app_store', 'normal');
select private.recompute_couple_premium(tests.v('couple1')::uuid);
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((public.get_pro_status()->>'pro')::boolean, false, 'lapsed: couple is not Pro');
select ok((public.get_pro_status()->>'last_expired_at')::timestamptz between now() - interval '3 days 1 minute' and now() - interval '2 days 23 hours', 'lapsed: partner sees the past expiry');

-- active Pro hides it
select tests.as_admin();
update public.user_entitlements set is_active = true, expires_at = now() + interval '30 days' where user_id = '00000000-0000-0000-0000-00000000000a';
select private.recompute_couple_premium(tests.v('couple1')::uuid);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((public.get_pro_status()->>'last_expired_at'), null, 'lapsed: active Pro has no last_expired_at');

-- call proposal expiry
select tests.as_admin();
insert into public.call_proposals (id, couple_id, proposer_id, recipient_id, "at", status) values
 ('00000000-0000-0000-0000-0000000000c1', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', now() - interval '2 days', 'pending'),
 ('00000000-0000-0000-0000-0000000000c2', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', now() + interval '2 days', 'pending');
select ok(private.expire_call_proposals() >= 1, 'calls: sweep expires the past pending proposal');
select is((select status from public.call_proposals where id = '00000000-0000-0000-0000-0000000000c1'), 'expired', 'calls: the old proposal is expired');
select is((select status from public.call_proposals where id = '00000000-0000-0000-0000-0000000000c2'), 'pending', 'calls: a future proposal stays pending');

-- DUO-08: a visible heart also queues a silent widget refresh
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.send_tap(gen_random_uuid());
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'tap' and collapse_key = 'tap_refresh' and silent), 1, 'taps: a visible heart also queues one silent tap_refresh');

select * from finish();
rollback;
