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
select plan(10);

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c']) c;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();

insert into public.memories (id, couple_id, user_id, kind, caption, milestone_date) values
  ('c0000000-0000-0000-0000-000000000011', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'milestone', 'Tea on two phones', '2026-12-24');
insert into public.memories (id, couple_id, user_id, kind, storage_path) values
  ('c0000000-0000-0000-0000-000000000012', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'voice', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/y.m4a');

select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.edit_memory('c0000000-0000-0000-0000-000000000011', 'Mine now', null)$$, 'P0001', 'MEMORY_NOT_FOUND', 'partner cannot edit words');
select throws_ok($$select public.delete_memory('c0000000-0000-0000-0000-000000000011')$$, 'P0001', 'MEMORY_NOT_FOUND', 'partner cannot delete words');

select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.edit_memory('c0000000-0000-0000-0000-000000000011', '  Tea again  ', '2026-12-23')$$, 'author edits words');
select is((select caption || '|' || milestone_date::text from public.memories where id = 'c0000000-0000-0000-0000-000000000011'), 'Tea again|2026-12-23', 'words and date stored');
select throws_ok($$select public.edit_memory('c0000000-0000-0000-0000-000000000011', '   ', null)$$, 'P0001', 'CAPTION_REQUIRED', 'words cannot become empty');
select throws_ok(format($$select public.edit_memory('c0000000-0000-0000-0000-000000000011', %L, null)$$, repeat('a', 281)), 'P0001', 'INVALID_CAPTION', 'still 280 at most');
select throws_ok($$select public.delete_memory('c0000000-0000-0000-0000-000000000012')$$, 'P0001', 'MEMORY_NOT_FOUND', 'voice stays out of reach');
select is(public.delete_memory('c0000000-0000-0000-0000-000000000011'), null::text, 'author deletes words, no photo path');
select is((select count(*)::int from public.memories where id = 'c0000000-0000-0000-0000-000000000011'), 0, 'words are gone');
select throws_ok($$select public.delete_memory('c0000000-0000-0000-0000-000000000011')$$, 'P0001', 'MEMORY_NOT_FOUND', 'deleting twice says so');

select * from finish();
rollback;
