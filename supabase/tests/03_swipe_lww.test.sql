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
create function tests.rows_affected(p_sql text) returns int language plpgsql as $f$
declare n int; begin execute p_sql; get diagnostics n = row_count; return n; end $f$;
select plan(3);
select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b']) c;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);
insert into public.date_cards (id, title, mode, budget, energy) values ('10000000-0000-0000-0000-000000000009', 'card z', 'apart', 1, 'low');

select tests.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.date_swipes (couple_id, user_id, card_id, liked, swiped_at)
  values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000009', true, now());
-- stale offline replay (older swiped_at) must not overwrite
update public.date_swipes set liked = false, swiped_at = now() - interval '1 hour'
  where card_id = '10000000-0000-0000-0000-000000000009';
select is((select liked from public.date_swipes where card_id = '10000000-0000-0000-0000-000000000009'), true, 'older swipe replay ignored (LWW)');
-- newer swipe wins
update public.date_swipes set liked = false, swiped_at = now() + interval '1 minute'
  where card_id = '10000000-0000-0000-0000-000000000009';
select is((select liked from public.date_swipes where card_id = '10000000-0000-0000-0000-000000000009'), false, 'newer swipe applied');
-- upsert path used by the offline outbox
insert into public.date_swipes (couple_id, user_id, card_id, liked, swiped_at)
  values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000009', true, now() - interval '2 hours')
  on conflict (couple_id, user_id, card_id) do update set liked = excluded.liked, swiped_at = excluded.swiped_at;
select is((select liked from public.date_swipes where card_id = '10000000-0000-0000-0000-000000000009'), false, 'stale upsert ignored');
select * from finish();
rollback;
