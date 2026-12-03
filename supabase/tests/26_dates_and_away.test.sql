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
select plan(14);

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c']) c;
select tests.as_admin();
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();

-- ===== birthday: validation and partner read
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.set_my_birthday(2, 29)$$, 'Feb 29 allowed');
select throws_ok($$select public.set_my_birthday(2, 30)$$, 'P0001', 'INVALID_DATE', 'Feb 30 rejected');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select birth_month::text || '-' || birth_day::text from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), '2-29', 'partner reads birth month and day');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), 0, 'outsider cannot read the birthday');
select throws_ok($$select public.set_my_birthday(5, 5)$$, 'P0001', 'NOT_PAIRED', 'unpaired cannot set a birthday');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.set_my_birthday(null, null)$$, 'null clears');
select is((select birth_month from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), null::smallint, 'birthday cleared');

-- ===== together_since
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.set_together_since(current_date + 30)$$, 'P0001', 'INVALID_DATE', 'future date rejected');
select throws_ok($$select public.set_together_since(date '1949-12-31')$$, 'P0001', 'INVALID_DATE', 'before 1950 rejected');
select public.set_together_since(date '2020-06-15');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((select together_since from public.couples limit 1), date '2020-06-15', 'either partner sees and can set the date');

-- ===== away summary: only the partner's items, only since p_since
select tests.as_admin();
insert into public.taps (id, couple_id, sender_id, kind, created_at) values
  (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'heart', now() - interval '1 hour'),
  (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'heart', now() - interval '1 hour'),
  (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'heart', now() - interval '3 days'),
  (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'heart', now() - interval '1 hour');
insert into public.doodles (id, couple_id, sender_id, recipient_id, kind, photo_path) values
  (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', 'photo', 'x/y.jpg');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((select hearts from public.get_away_summary(now() - interval '2 hours')), 2, 'counts only the partner hearts since p_since');
select is((select doodles from public.get_away_summary(now() - interval '2 hours')), 1, 'counts a doodle sent to me');
select is((select hearts from public.get_away_summary(now() - interval '30 days')), 3, 'p_since is capped to 7 days');
select tests.as_anon();
select throws_ok($$select * from public.get_away_summary(now())$$, '42501', null, 'anon denied');

select * from finish();
rollback;
