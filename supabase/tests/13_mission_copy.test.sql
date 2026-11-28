-- QA-E16 (migration 20261128000016_mission_copy.sql)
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

select plan(5);

select tests.mkuser(('00000000-0000-0000-0016-00000000000'||c)::uuid, 'u16'||c) from unnest(array['a','b']) c;
update public.profiles set display_name = 'Mika' where id = '00000000-0000-0000-0016-00000000000b';
select tests.as_user('00000000-0000-0000-0016-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0016-00000000000b');
select tests.setv('couple', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_user('00000000-0000-0000-0016-00000000000a');
select count(*) from public.get_my_mission();
select tests.as_admin();
update public.user_missions set mission_id = (select id from public.mission_catalog where body like '%noticed about {partner} this week%')
  where user_id = '00000000-0000-0000-0016-00000000000a';
select tests.as_user('00000000-0000-0000-0016-00000000000a');
select is((select body from public.get_my_mission()),
  'Write down three small things you noticed about Mika this week and tell them one tonight.', 'mission text names the partner');
select tests.as_admin();
update public.profiles set display_name = '' where id = '00000000-0000-0000-0016-00000000000b';
select tests.as_user('00000000-0000-0000-0016-00000000000a');
select ok((select body from public.get_my_mission()) like '%about your partner this week and tell them one tonight.', 'falls back to your partner');
select tests.as_admin();
select is((select count(*)::int from public.mission_catalog where body ~* '\m(she|her|hers|he|him|his)\M'), 0, 'no gendered pronouns in the catalog');
select is((select count(*)::int from public.mission_catalog where body like '%—%'), 0, 'no em dashes in the catalog');
select is((select count(*)::int from public.mission_catalog where body like '%{partner}%{partner}%'), 0, 'no body repeats the partner placeholder');

select * from finish();
rollback;
