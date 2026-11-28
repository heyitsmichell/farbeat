-- QA batch 1 fixes (migration 20261127000014_qa_fixes.sql)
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

select plan(40);

select tests.mkuser(('00000000-0000-0000-0011-0000000000'||c)::uuid, 'qa11_'||c)
  from unnest(array['a1','b1','c1','d1','e1','f1','a2','b2','a3','b3']) c;

-- ================================================================ QA-O15 / QA-D01: timezone update as owner
select tests.as_user('00000000-0000-0000-0011-0000000000a1');
select lives_ok($$update public.profiles set timezone = 'Europe/Berlin' where id = '00000000-0000-0000-0011-0000000000a1'$$,
  'authenticated owner can update own profile timezone');
select is((select timezone from public.profiles where id = '00000000-0000-0000-0011-0000000000a1'), 'Europe/Berlin', 'timezone stored');
select throws_ok($$update public.profiles set timezone = 'Mars/Olympus' where id = '00000000-0000-0000-0011-0000000000a1'$$,
  '23514', null, 'invalid IANA timezone still rejected');
select tests.as_admin();
select ok((select p.prosecdef from pg_proc p where p.oid = 'private.validate_timezone()'::regprocedure), 'validate_timezone is SECURITY DEFINER');
select ok(has_function_privilege('authenticated', 'private.valid_heartbeat_pattern(jsonb)', 'execute'),
  'CHECK validator valid_heartbeat_pattern executable by authenticated');

-- ================================================================ QA-A07 / QA-A08: bucket rules
select is((select file_size_limit::bigint from storage.buckets where id = 'voices'), 3145728::bigint, 'voices 3 MB');
select is((select allowed_mime_types from storage.buckets where id = 'voices'),
  array['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac']::text[], 'voices audio types (app sends audio/mp4)');
select is((select file_size_limit::bigint from storage.buckets where id = 'doodles'), 5242880::bigint, 'doodles 5 MB');
select is((select allowed_mime_types from storage.buckets where id = 'doodles'),
  array['image/png', 'image/jpeg', 'image/webp']::text[], 'doodles image types (app sends image/jpeg)');
select is((select file_size_limit::bigint from storage.buckets where id = 'memories'), 10485760::bigint, 'memories 10 MB');
select is((select allowed_mime_types from storage.buckets where id = 'memories'),
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic']::text[], 'memories image types');
select is((select file_size_limit::bigint from storage.buckets where id = 'avatars'), 2097152::bigint, 'avatars 2 MB');
select is((select allowed_mime_types from storage.buckets where id = 'avatars'),
  array['image/jpeg', 'image/png', 'image/webp']::text[], 'avatars image types');

-- ================================================================ QA-A09: per-user daily upload cap
select tests.as_user('00000000-0000-0000-0011-0000000000a1');
select tests.setv('codeA', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0011-0000000000b1');
select tests.setv('coupleAB', public.join_couple_by_code(tests.v('codeA'))::text);
select tests.as_admin();
insert into storage.objects (bucket_id, name)
select 'voices', tests.v('coupleAB') || '/00000000-0000-0000-0011-0000000000a1/q' || i || '.m4a' from generate_series(1, 30) i;
select tests.as_user('00000000-0000-0000-0011-0000000000a1');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('voices', tests.v('coupleAB') || '/00000000-0000-0000-0011-0000000000a1/over.m4a')$$,
  '42501', null, 'voices: 31st upload in 24 h rejected');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('doodles', tests.v('coupleAB') || '/00000000-0000-0000-0011-0000000000a1/d.jpg')$$,
  'doodles cap counted separately per bucket');
select tests.as_user('00000000-0000-0000-0011-0000000000b1');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('voices', tests.v('coupleAB') || '/00000000-0000-0000-0011-0000000000b1/v.m4a')$$,
  'voices cap is per user (partner unaffected)');

-- ================================================================ QA-A10: invite lockout keyed on the user
select tests.as_user('00000000-0000-0000-0011-0000000000e1');
select tests.setv('codeE', (select invite_code from public.create_invite()));
select set_config('request.headers', '{"x-forwarded-for":"7.7.7.7"}', true);
select tests.as_user('00000000-0000-0000-0011-0000000000c1');
select public.join_couple_by_code('QAZZZ' || i) from generate_series(1, 5) i;
select throws_ok($$select public.join_couple_by_code(tests.v('codeE'))$$, 'P0001', 'RATE_LIMITED', 'user locked after 5 bad codes');
select tests.as_user('00000000-0000-0000-0011-0000000000d1');
select isnt(public.join_couple_by_code(tests.v('codeE')), null, 'other user on the same IP can still pair');
select tests.as_admin();
insert into private.invite_attempts (user_id, ip) select null, '8.8.8.8' from generate_series(1, 50);
select set_config('request.headers', '{"x-forwarded-for":"8.8.8.8"}', true);
select tests.as_user('00000000-0000-0000-0011-0000000000f1');
select throws_ok($$select public.join_couple_by_code('QAYYYY')$$, 'P0001', 'RATE_LIMITED', 'IP backstop: 50 failures per hour');
select set_config('request.headers', '', true);
select tests.as_admin();

-- ================================================================ QA-A12: RLS + rls_auto_enable
select ok((select relrowsecurity from pg_class where oid = 'private.invite_attempts'::regclass), 'invite_attempts RLS on');
select ok((select relrowsecurity from pg_class where oid = 'private.invite_tombstones'::regclass), 'invite_tombstones RLS on');
select ok((select relrowsecurity from pg_class where oid = 'private.edge_calls'::regclass), 'edge_calls RLS on');
select ok((select relrowsecurity from pg_class where oid = 'private.job_failures'::regclass), 'job_failures RLS on');
select ok(case when to_regprocedure('public.rls_auto_enable()') is null then true
               else not has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute')
                    and not has_function_privilege('anon', 'public.rls_auto_enable()', 'execute') end,
  'rls_auto_enable not executable by anon/authenticated');

-- ================================================================ QA-O07: push_tokens owner delete (app: delete().eq('token', t))
select tests.as_user('00000000-0000-0000-0011-0000000000a1');
select public.register_push_token('qa11-tok-a', 'ios');
select is(tests.rows_affected($$delete from public.push_tokens where token = 'qa11-tok-a'$$), 1, 'owner deletes own push token by token');
select tests.as_user('00000000-0000-0000-0011-0000000000a1');
select public.register_push_token('qa11-tok-a2', 'ios');
select tests.as_user('00000000-0000-0000-0011-0000000000b1');
select is(tests.rows_affected($$delete from public.push_tokens where token = 'qa11-tok-a2'$$), 0, 'other user cannot delete the token');
select tests.as_admin();

-- ================================================================ QA-A06: job_failures capture
insert into private.edge_calls (request_id, fn) values (990000001, 'purge-archived');
select is(private.record_edge_failure(990000001, 500, false, null, now()), true, 'HTTP 500 recorded');
select is((select fn from private.job_failures where request_id = 990000001), 'purge-archived', 'function name captured');
select is(private.record_edge_failure(990000002, 200, false, null, now()), false, '2xx ignored');
select is(private.record_edge_failure(990000001, 500, false, null, now()), false, 'same response not recorded twice');
select is(private.record_edge_failure(990000003, null, true, 'Timeout of 5000 ms reached', now()), true, 'timeout recorded');
select lives_ok($$select private.scan_edge_failures()$$, 'scan runs with or without pg_net');

-- ================================================================ QA-A05 / QA-A13: purge
select tests.as_user('00000000-0000-0000-0011-0000000000a2');
select tests.setv('codeG', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0011-0000000000b2');
select tests.setv('coupleG', public.join_couple_by_code(tests.v('codeG'))::text);
select tests.as_admin();
insert into public.cargo_items (couple_id, kind, reason, milestone_key) values (tests.v('coupleG')::uuid, 'paper_star', 'visit', 'qa11');
select tests.as_user('00000000-0000-0000-0011-0000000000a2');
select public.unpair_couple();
select tests.as_admin();
select is((select count(*)::int from public.svc_purge_archived_couples() p where p.couple_id = tests.v('coupleG')::uuid), 0,
  'fresh archive with members kept (30-day window)');
update public.couples set archived_at = now() - interval '31 days' where id = tests.v('coupleG')::uuid;
select is((select count(*)::int from public.svc_purge_archived_couples() p where p.couple_id = tests.v('coupleG')::uuid), 1,
  'archive older than 30 days purged');
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('coupleG')::uuid), 0, 'dependents cascade');
select is((select count(*)::int from private.invite_tombstones where couple_id = tests.v('coupleG')::uuid), 0, 'tombstones cascade');

select tests.as_user('00000000-0000-0000-0011-0000000000a3');
select tests.setv('codeI', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0011-0000000000b3');
select tests.setv('coupleI', public.join_couple_by_code(tests.v('codeI'))::text);
select public.unpair_couple();
select tests.as_admin();
delete from public.couple_members where couple_id = tests.v('coupleI')::uuid; -- as if both auth users were deleted
select is((select count(*)::int from public.svc_purge_archived_couples() p where p.couple_id = tests.v('coupleI')::uuid), 1,
  'archive with no members left purged immediately');

-- follow_tz pref (batch 2A)
select tests.as_user('00000000-0000-0000-0011-0000000000a1');
select is((public.set_my_prefs('{"follow_tz": false}'::jsonb)->>'follow_tz')::boolean, false, 'follow_tz false is stored');
select is((public.set_my_prefs('{"follow_tz": "yes"}'::jsonb)->>'follow_tz')::boolean, false, 'non-boolean follow_tz ignored');
select is(public.set_my_prefs('{"follow_tz": null}'::jsonb) ? 'follow_tz', false, 'null removes follow_tz');
select * from finish();
rollback;
