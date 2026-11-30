-- R9-02 letter push copy per unlock type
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
create function tests.rows_affected(p_sql text) returns int language plpgsql as $f$
declare n int; begin execute p_sql; get diagnostics n = row_count; return n; end $f$;
grant execute on all functions in schema tests to public;
select plan(3);

select tests.mkuser(('00000000-0000-0000-0024-00000000000'||c)::uuid, 'u24'||c) from unnest(array['a','b']) c;
update public.profiles set display_name = 'Mika' where id = '00000000-0000-0000-0024-00000000000a';
update public.profiles set sleep_start = '00:00', sleep_end = '00:00';
select tests.as_user('00000000-0000-0000-0024-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0024-00000000000b');
select tests.setv('couple', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0024-00000000000a', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);
select tests.as_user('00000000-0000-0000-0024-00000000000a');
insert into public.letters (id, couple_id, author_id, recipient_id, title, unlock_type, unlock_at) values
  ('a0000000-0000-0000-0024-000000000001', tests.v('couple')::uuid, '00000000-0000-0000-0024-00000000000a', '00000000-0000-0000-0024-00000000000b', 'f', 'feeling', null),
  ('a0000000-0000-0000-0024-000000000002', tests.v('couple')::uuid, '00000000-0000-0000-0024-00000000000a', '00000000-0000-0000-0024-00000000000b', 'd', 'date', '2027-02-14 12:00:00+00'),
  ('a0000000-0000-0000-0024-000000000003', tests.v('couple')::uuid, '00000000-0000-0000-0024-00000000000a', '00000000-0000-0000-0024-00000000000b', 'r', 'reunion', null);
select tests.as_admin();
select is((select body from public.notification_outbox where kind = 'letter_sent' and payload->>'letter_id' = 'a0000000-0000-0000-0024-000000000001'), 'Mika left you a letter 💌', 'feeling copy');
select is((select body from public.notification_outbox where kind = 'letter_sent' and payload->>'letter_id' = 'a0000000-0000-0000-0024-000000000002'), 'Mika sealed a letter for 14 Feb 💌', 'date copy');
select is((select body from public.notification_outbox where kind = 'letter_sent' and payload->>'letter_id' = 'a0000000-0000-0000-0024-000000000003'), 'Mika sealed a letter for when you''re together 💌', 'reunion copy');

select * from finish();
rollback;
