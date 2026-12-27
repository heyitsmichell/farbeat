-- Security fixes, part 1: files (docs/CONTRACT-security-fixes-2026-12-27.md, 0067).
begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
create table tests.ctx (k text primary key, v text);
grant all on tests.ctx to public;
create function tests.setv(p_k text, p_v text) returns void language sql as $f$ insert into tests.ctx values (p_k, p_v) on conflict (k) do update set v = excluded.v $f$;
create function tests.v(p_k text) returns text language sql as $f$ select v from tests.ctx where k = p_k $f$;
create function tests.id(p_c text) returns uuid language sql immutable as $f$ select ('00000000-0000-0000-0059-00000000000' || p_c)::uuid $f$;
create function tests.as_user(p_c text) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', tests.id(p_c), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', tests.id(p_c)::text, true);
  execute 'set local role authenticated';
end $f$;
create function tests.as_admin() returns void language plpgsql as $f$
begin execute 'reset role'; end $f$;
create function tests.path(p_couple text, p_user text, p_file text) returns text language sql as $f$
  select tests.v(p_couple) || '/' || tests.id(p_user) || '/' || p_file $f$;
-- a stored file; p_age is how long ago it was uploaded
create function tests.obj(p_bucket text, p_name text, p_age interval default '0', p_bytes bigint default 1) returns void language sql as $f$
  insert into storage.objects (bucket_id, name, created_at, updated_at, metadata)
  values (p_bucket, p_name, now() - p_age, now() - p_age, case when p_bytes is not null then jsonb_build_object('size', p_bytes) end) $f$;
create function tests.wipe() returns void language plpgsql as $f$
begin
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects;
end $f$;
-- an upload by the current role: true when the rules let it through
create function tests.up(p_bucket text, p_name text) returns boolean language plpgsql as $f$
begin
  insert into storage.objects (bucket_id, name) values (p_bucket, p_name);
  return true;
exception when insufficient_privilege then return false;
end $f$;
create function tests.pair(p_key text, p_a text, p_b text) returns void language plpgsql as $f$
begin
  insert into auth.users (id, email) values (tests.id(p_a), 's59' || p_a || '@example.test'), (tests.id(p_b), 's59' || p_b || '@example.test');
  perform tests.as_user(p_a);
  perform tests.setv('code', (select invite_code from public.create_invite()));
  perform tests.as_user(p_b);
  perform tests.setv(p_key, public.join_couple_by_code(tests.v('code'))::text);
  perform tests.as_admin();
end $f$;
create function tests.pro(p_c text) returns void language plpgsql as $f$
begin
  perform public.svc_apply_entitlement(tests.id(p_c), true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);
end $f$;
-- every file svc_dead_files would delete, as "bucket/name"
create function tests.dead(p_name text) returns boolean language sql as $f$
  select exists (select 1 from public.svc_dead_files(1000) d where d.name = p_name) $f$;
grant execute on all functions in schema tests to public;

select no_plan();

select tests.wipe();
select tests.pair('c1', 'a', 'b');
insert into auth.users (id, email) values (tests.id('9'), 's59alone@example.test');
insert into private.video_testers values (tests.v('c1')::uuid);
update private.storage_watch set paused = false;

-- ================================================ upload room
select results_eq($$select bucket, premium, day_files, day_mb from private.upload_limits order by 1, 2$$,
  $$values ('doodles',false,60,60), ('doodles',true,60,60), ('memories',false,50,150), ('memories',true,80,300),
           ('videos',false,10,150), ('videos',true,50,600), ('voices',false,30,30), ('voices',true,30,30)$$, 'the limits');

create function tests.limits(p_premium boolean) returns setof text language plpgsql as $f$
declare l record; k text;
begin
  for l in select * from private.upload_limits where premium = p_premium order by bucket loop
    k := l.bucket || case when p_premium then ' Pro' else ' free' end;
    perform tests.wipe();
    perform tests.obj(l.bucket, tests.path('c1', 'a', 'n' || n)) from generate_series(1, l.day_files - 1) n;
    perform tests.obj(l.bucket, tests.path('c1', 'a', 'old' || n), '25 hours', 999999999) from generate_series(1, 2) n;
    perform tests.obj(l.bucket, tests.path('c1', 'b', 'partner'), '0', 999999999);
    perform tests.as_user('a');
    return next ok(private.upload_room(l.bucket), k || ': one file under the limit');
    perform tests.as_admin();
    perform tests.obj(l.bucket, tests.path('c1', 'a', 'last'), '0', null);
    perform tests.as_user('a');
    return next ok(not private.upload_room(l.bucket), k || ': at the file limit');
    perform tests.as_admin();
    perform tests.wipe();
    perform tests.obj(l.bucket, tests.path('c1', 'a', 'big'), '0', l.day_mb * 1048576::bigint - 1);
    perform tests.as_user('a');
    return next ok(private.upload_room(l.bucket), k || ': one byte under the size limit');
    perform tests.as_admin();
    perform tests.obj(l.bucket, tests.path('c1', 'a', 'byte'), '0', 1);
    perform tests.as_user('a');
    return next ok(not private.upload_room(l.bucket), k || ': at the size limit');
    perform tests.as_admin();
  end loop;
end $f$;
select * from tests.limits(false);
select tests.pro('a');
select * from tests.limits(true);
select tests.wipe();
select tests.as_user('a');
select ok(not private.upload_room('avatars'), 'no limit row, no room');

-- the policies use it
select tests.as_admin();
create function tests.wired(p_bucket text, p_file text, p_full bigint, p_label text) returns setof text language plpgsql as $f$
begin
  perform tests.as_user('a');
  return next ok(tests.up(p_bucket, tests.path('c1', 'a', 'ok-' || p_file)), p_label || ': upload with room');
  perform tests.as_admin();
  perform tests.wipe();
  perform tests.obj(p_bucket, tests.path('c1', 'a', 'full-' || p_file), '0', p_full);
  perform tests.as_user('a');
  return next ok(not tests.up(p_bucket, tests.path('c1', 'a', 'no-' || p_file)), p_label || ': refused without room');
  perform tests.as_admin();
  perform tests.wipe();
end $f$;
select * from tests.wired('memories', 'p.jpg', 314572800, 'memories Pro policy');
select * from tests.wired('videos', 'p.mp4', 629145600, 'videos policy');
select * from tests.wired('doodles', 'p.jpg', 62914560, 'doodles policy');
select * from tests.wired('voices', 'p.m4a', 31457280, 'voices policy');
delete from public.user_entitlements where user_id = tests.id('a');
select private.recompute_couple_premium(tests.v('c1')::uuid);
update public.app_config set free_photo_memories = 5;
select * from tests.wired('memories', 'f.jpg', 157286400, 'memories free policy');

-- no active couple
select tests.as_user('9');
select ok(not private.upload_room('memories') and not private.upload_room('videos') and not private.upload_room('doodles')
          and not private.upload_room('voices'), 'no couple: no room anywhere');
select ok(not tests.up('doodles', tests.id('9') || '/' || tests.id('9') || '/x.jpg'), 'no couple: upload refused');

-- unused videos
select tests.as_admin();
select tests.obj('videos', tests.path('c1', 'a', 'u' || n || '.mp4'), '2 days') from generate_series(1, 4) n;
select tests.obj('videos', tests.path('c1', 'a', 'used.mp4'), '2 days');
insert into public.videos (id, couple_id, sender_id, recipient_id, storage_path, duration_ms)
values (gen_random_uuid(), tests.v('c1')::uuid, tests.id('a'), tests.id('b'), tests.path('c1', 'a', 'used.mp4'), 5000);
select tests.as_user('a');
select is(private.unused_uploads('videos'), 4, 'a used video is not counted');
select ok(tests.up('videos', tests.path('c1', 'a', 'fifth.mp4')), 'four unused: may upload');
select ok(not tests.up('videos', tests.path('c1', 'a', 'sixth.mp4')), 'five unused: refused');

-- ================================================ memories are written through the server only
select tests.as_admin();
select tests.wipe();
select tests.pro('a');
select tests.as_user('a');
select throws_ok($$insert into public.memories (couple_id, user_id, kind, storage_path) values (tests.v('c1')::uuid, tests.id('a'), 'photo', tests.path('c1','a','d.jpg'))$$, '42501', null, 'no direct insert, even on Pro');
select lives_ok($$select public.add_memory('59000000-0000-0000-0000-000000000001', tests.path('c1','a','m.jpg'), 'one', null)$$, 'add_memory works');
select throws_ok($$update public.memories set caption = 'x' where id = '59000000-0000-0000-0000-000000000001'$$, '42501', null, 'no direct update');
select lives_ok($$select public.edit_memory('59000000-0000-0000-0000-000000000001', 'two', null)$$, 'edit_memory works');
select is((select caption from public.memories where id = '59000000-0000-0000-0000-000000000001'), 'two', 'and it changed');

-- the date photo cap: a free couple with no free photo left
select tests.as_admin();
delete from public.user_entitlements where user_id = tests.id('a');
select private.recompute_couple_premium(tests.v('c1')::uuid);
update public.app_config set free_photo_memories = 0;
delete from private.map_testers;
create function tests.save_date(p_n int, p_photo boolean) returns void language plpgsql as $f$
declare v_date uuid := gen_random_uuid(); v_path text;
begin
  insert into public.date_sessions (id, couple_id, title, minutes, steps, created_by, started_at, step, finished_at)
  values (v_date, tests.v('c1')::uuid, 'Tea', 30, '[]'::jsonb, tests.id('a'), now() - interval '1 minute', 1, now());
  if p_photo then v_path := tests.path('c1', 'a', 'date' || p_n || '.jpg'); perform tests.obj('memories', v_path); end if;
  perform tests.as_user('a');
  perform public.date_save(v_date, ('59000000-0000-0000-0000-0000000001' || lpad(p_n::text, 2, '0'))::uuid, null, v_path);
  perform tests.as_admin();
end $f$;
select lives_ok('select tests.save_date(' || n || ', true)', 'date photo ' || n || ' of 3 is saved') from generate_series(1, 3) n;
select throws_ok($$select tests.save_date(4, true)$$, 'P0001', 'PRO_REQUIRED', 'the fourth needs Pro');
select tests.as_admin();
select lives_ok($$select tests.save_date(5, false)$$, 'without a photo it still saves');

-- unused photos stop the date upload
select tests.wipe();
insert into public.date_sessions (id, couple_id, title, minutes, steps, created_by, started_at, step)
values ('59000000-0000-0000-0000-0000000002ff', tests.v('c1')::uuid, 'Walk', 30, '[]'::jsonb, tests.id('a'), now() - interval '1 minute', 1);
select tests.obj('memories', tests.path('c1', 'a', 'spare' || n || '.jpg'), '2 days') from generate_series(1, 5) n;
select tests.as_user('a');
select ok(tests.up('memories', tests.path('c1', 'a', 'sixth.jpg')), 'five unused: a date photo may go up');
select ok(not tests.up('memories', tests.path('c1', 'a', 'seventh.jpg')), 'six unused: refused');
select tests.as_admin();
select tests.wipe();
select tests.obj('memories', tests.path('c1', 'a', 'full.jpg'), '30 seconds', 157286400);
select tests.as_user('a');
select ok(not tests.up('memories', tests.path('c1', 'a', 'eighth.jpg')), 'memories date policy: refused without room');

-- keep_hunt_photo
select tests.as_admin();
select tests.pro('a');
insert into public.games (id, couple_id, kind, status, state, result, created_by)
values ('59000000-0000-0000-0000-000000000300', tests.v('c1')::uuid, 'hunt', 'done', '{}',
  jsonb_build_object('photo_path', tests.path('c1','a','hunt.jpg'), 'by', tests.id('a'), 'prompt', 'Sky'), tests.id('b'));
select tests.as_user('b');
select lives_ok($$select public.keep_hunt_photo('59000000-0000-0000-0000-000000000300')$$, 'keep_hunt_photo works');

-- ================================================ reported items still count as history
select tests.as_admin();
insert into public.memories (id, couple_id, user_id, kind, caption, milestone_date)
select ('59000000-0000-0000-0000-0000000004' || lpad(n::text, 2, '0'))::uuid, tests.v('c1')::uuid, tests.id('a'), 'milestone', 'Story ' || n,
       (date '2026-01-05' + make_interval(months => n))::date from generate_series(1, 6) n;
delete from public.memories where couple_id = tests.v('c1')::uuid and caption is distinct from null and caption not like 'Story %';
select tests.as_user('b');
select public.report('59000000-0000-0000-0000-000000000401','memory','59000000-0000-0000-0000-000000000401',null,null,null);
select tests.setv('game', public.start_game('59000000-0000-0000-0000-000000000402', 'remember', '{}')::text);
select ok(tests.v('game') like '%Story 2%' and tests.v('game') not like '%Story 1"%', 'the game leaves the reported item out');

-- ================================================ proof of a report
select tests.as_admin();
select tests.wipe();
delete from private.reports;
select is((select public::text from storage.buckets where id = 'evidence'), 'false', 'a private evidence bucket');
select is((select count(*)::int from pg_policies where schemaname = 'storage' and policyname like '%obj_insert%' and with_check like '%upload_room%'), 6, 'all six upload policies ask for room');
select is((select count(*)::int from pg_policies where schemaname = 'storage' and coalesce(qual, '') || coalesce(with_check, '') like '%''evidence''%'), 0, 'with no client policy');
create or replace function private.call_edge_function(p_fn text, p_body jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $f$
begin insert into tests.ctx values ('kick', p_fn) on conflict (k) do update set v = excluded.v; end $f$;

insert into public.memories (id, couple_id, user_id, kind, storage_path) values
  ('59000000-0000-0000-0000-000000000501', tests.v('c1')::uuid, tests.id('a'), 'photo', tests.path('c1','a','r.jpg'));
select tests.obj('memories', tests.path('c1','a','r.jpg'), '8 days');
insert into public.letters (id, couple_id, author_id, recipient_id, title, unlock_type, opened_at) values
  ('59000000-0000-0000-0000-000000000502', tests.v('c1')::uuid, tests.id('a'), tests.id('b'), 'L', 'feeling', now()),
  ('59000000-0000-0000-0000-000000000503', tests.v('c1')::uuid, tests.id('a'), tests.id('b'), 'M', 'feeling', now());
insert into public.letter_bodies (letter_id, media_path) values
  ('59000000-0000-0000-0000-000000000502', tests.path('c1','a','letters/l.jpg')),
  ('59000000-0000-0000-0000-000000000503', tests.path('c1','a','../' || tests.id('b') || '/x.jpg'));
insert into public.doodles (id, couple_id, sender_id, recipient_id, kind, photo_path) values
  ('59000000-0000-0000-0000-000000000504', tests.v('c1')::uuid, tests.id('a'), tests.id('b'), 'photo', tests.path('c1','b','theirs.jpg'));
update private.reports set emailed_at = now();
select tests.as_user('b');
select public.report('59000000-0000-0000-0000-000000000601','memory','59000000-0000-0000-0000-000000000501',null,null,null);
select tests.as_admin();
select is(tests.v('kick'), 'report-email', 'a new report with a file calls report-email');
update private.reports set emailed_at = now();
delete from tests.ctx where k = 'kick';
select tests.as_user('b');
select public.report('59000000-0000-0000-0000-000000000602','letter','59000000-0000-0000-0000-000000000502',null,null,null);
select tests.as_admin();
select is(tests.v('kick'), 'report-email', 'even when no email is due');
select is((select bucket || ':' || object_path from private.reports where id = '59000000-0000-0000-0000-000000000602'),
  'memories:' || tests.path('c1','a','letters/l.jpg'), 'a letter file is kept too');
select tests.as_user('b');
select public.report('59000000-0000-0000-0000-000000000603','letter','59000000-0000-0000-0000-000000000503',null,null,null);
select public.report('59000000-0000-0000-0000-000000000604','doodle','59000000-0000-0000-0000-000000000504',null,null,null);
select tests.as_admin();
select is((select count(*)::int from private.reports where id in ('59000000-0000-0000-0000-000000000603','59000000-0000-0000-0000-000000000604')
            and bucket is null and object_path is null), 2, 'a path with .. or outside the reported folder is not kept');

select tests.as_user('a');
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where name = tests.path('c1','a','r.jpg');
select tests.as_admin();
select ok(private.is_reported_object('memories', tests.path('c1','a','r.jpg'))
  and exists (select 1 from storage.objects where name = tests.path('c1','a','r.jpg')), 'before the copy the file cannot be deleted');
delete from public.memories where id = '59000000-0000-0000-0000-000000000501';
select ok(not tests.dead(tests.path('c1','a','r.jpg')), 'and the clean-up leaves it');

select is((select count(*)::int from public.svc_claim_evidence()), 2, 'two files wait for a copy');
select is((select count(*)::int from public.svc_claim_evidence()), 2, 'a failed copy is offered again');
select is((select min(evidence_tries) from private.reports where object_path is not null), 2, 'tries are counted');
update private.reports set evidence_tries = 10 where id = '59000000-0000-0000-0000-000000000602';
select results_eq($$select id from public.svc_claim_evidence()$$, $$values ('59000000-0000-0000-0000-000000000601'::uuid)$$, 'ten tries at most');
select public.svc_finish_evidence('59000000-0000-0000-0000-000000000601', '59000000-0000-0000-0000-000000000601/r.jpg');
select is((select count(*)::int from public.svc_claim_evidence()), 0, 'finished is not claimed again');
select ok(not private.is_reported_object('memories', tests.path('c1','a','r.jpg')), 'after the copy it is an ordinary file');
select ok(tests.dead(tests.path('c1','a','r.jpg')), 'which the clean-up may take');
select ok(private.is_reported_object('memories', tests.path('c1','a','letters/l.jpg')), 'still waiting');
update private.reports set created_at = now() - interval '61 minutes' where id = '59000000-0000-0000-0000-000000000602';
select ok(not private.is_reported_object('memories', tests.path('c1','a','letters/l.jpg')), 'held for an hour at most');
update private.reports set emailed_at = now(), evidence_tries = 0, evidence_at = null where id = '59000000-0000-0000-0000-000000000602';
delete from tests.ctx where k = 'kick';
select private.kick_report_email();
select is(tests.v('kick'), 'report-email', 'the timer calls while evidence waits');
update private.reports set evidence_at = now() where object_path is not null;
delete from tests.ctx where k = 'kick';
select private.kick_report_email();
select is(tests.v('kick'), null, 'and not when nothing waits');

-- ================================================ after a block
-- c blocks d (the one who made the invite blocks), f blocks e (the one who joined), g and h only unpair
select tests.pair('c2', 'c', 'd');
select tests.pair('c3', 'e', 'f');
select tests.pair('c4', '1', '2');
create function tests.memories(p_key text, p_a text, p_b text) returns void language plpgsql as $f$
declare u text;
begin
  foreach u in array array[p_a, p_b] loop
    insert into public.memories (id, couple_id, user_id, kind, storage_path)
    values (('59000000-0000-0000-0001-00000000000' || u)::uuid, tests.v(p_key)::uuid, tests.id(u), 'photo', tests.path(p_key, u, 'k.jpg'));
    perform tests.obj('memories', tests.path(p_key, u, 'k.jpg'));
  end loop;
end $f$;
select tests.memories('c2', 'c', 'd');
select tests.memories('c3', 'e', 'f');
select tests.memories('c4', '1', '2');
insert into public.songs (id, couple_id, sender_id, recipient_id, provider, url, title)
select gen_random_uuid(), tests.v('c4')::uuid, tests.id(x), tests.id(y), 'youtube', 'https://youtu.be/abcdefghijk', 'S' from (values ('1','2'), ('2','1')) v(x, y);
insert into public.focus_sessions (id, couple_id, user_id, minutes, started_at, ends_at)
select gen_random_uuid(), tests.v('c4')::uuid, tests.id(x), 25, now(), now() + interval '25 minutes' from unnest(array['1','2']) x;
insert into public.draw_sessions (id, couple_id, started_by)
select gen_random_uuid(), tests.v('c4')::uuid, tests.id(x) from unnest(array['1','2']) x;
select tests.as_user('1');
select is((select count(*)::int from public.songs) || '/' || (select count(*)::int from public.focus_sessions) || '/' || (select count(*)::int from public.draw_sessions),
  '2/2/2', 'paired: songs, focus and drawing sessions of both');
select tests.as_user('c');
select public.block_partner(tests.v('c2')::uuid);
select tests.as_user('f');
select public.block_partner(tests.v('c3')::uuid);
select tests.as_user('1');
select public.unpair_couple();
select tests.as_admin();
create function tests.sees(p_u text) returns setof text language plpgsql as $f$
declare rows_ text; files_ text;
begin
  perform tests.as_user(p_u);
  select string_agg(right(user_id::text, 1), '' order by user_id) into rows_ from public.memories;
  select string_agg(right(split_part(name, '/', 2), 1), '' order by split_part(name, '/', 2)) into files_ from storage.objects where bucket_id = 'memories';
  perform tests.as_admin();
  return next rows_ || ' ' || files_;
end $f$;
select is(tests.sees(u), u || ' ' || u, 'after a block ' || u || ' sees only their own rows and files') from unnest(array['c','d','e','f']) u;
select is(tests.sees(u), '12 12', 'after a normal unpair ' || u || ' still sees both') from unnest(array['1','2']) u;
select tests.as_user('1');
select is((select count(*)::int from public.songs where sender_id = tests.id('1')) || '/' || (select count(*)::int from public.songs)
  || '/' || (select count(*)::int from public.focus_sessions) || '/' || (select count(*)::int from public.draw_sessions),
  '1/1/1/1', 'after an unpair only your own songs, focus and drawing sessions');
select is((select string_agg(right(user_id::text,1), '') from public.focus_sessions) || (select string_agg(right(started_by::text,1), '') from public.draw_sessions), '11', 'yours');

-- deleting in an archived space
select tests.as_user('d');
select throws_ok($$select public.delete_memory('59000000-0000-0000-0001-00000000000c')$$, 'P0001', 'NOT_PAIRED', 'not the other person''s memory');
select is(public.delete_memory('59000000-0000-0000-0001-00000000000d'), tests.path('c2','d','k.jpg'), 'your own can still be deleted');
select tests.as_user('9');
select throws_ok($$select public.delete_memory('59000000-0000-0000-0001-00000000000c')$$, 'P0001', 'NOT_PAIRED', 'never a member: as before');
select tests.as_admin();
update public.couples set archived_at = now() - interval '31 days' where id = tests.v('c2')::uuid;
select tests.as_user('c');
select throws_ok($$select public.delete_memory('59000000-0000-0000-0001-00000000000c')$$, 'P0001', 'NOT_PAIRED', 'not after 30 days');
select tests.as_user('a');
select throws_ok($$select public.delete_memory('59000000-0000-0000-0001-00000000000e')$$, 'P0001', 'MEMORY_NOT_FOUND', 'paired: the same error as before');

-- ================================================ files nobody needs
select tests.as_admin();
select tests.wipe();
delete from private.reports;
-- exports
select tests.obj('exports', tests.id('a') || '/old.json', '8 days');
select tests.obj('exports', tests.id('a') || '/fresh.json', '6 days');
insert into storage.objects (bucket_id, name, created_at, updated_at) values ('exports', tests.id('a') || '/again.json', now() - interval '8 days', now());
select tests.obj('exports', '59000000-0000-0000-0000-00000000dead/gone.json');
select ok(tests.dead(tests.id('a') || '/old.json'), 'exports: older than 7 days');
select ok(not tests.dead(tests.id('a') || '/fresh.json'), 'exports: a fresh one stays');
select ok(not tests.dead(tests.id('a') || '/again.json'), 'exports: rewritten lately stays');
select ok(tests.dead('59000000-0000-0000-0000-00000000dead/gone.json'), 'exports: the account is gone');
-- evidence
create function tests.proof(p_n text, p_created interval, p_handled interval, p_prefix text default '') returns void language sql as $f$
  insert into private.reports (id, couple_id, kind, item_id, created_at, handled_at, evidence_path, evidence_at)
  values (gen_random_uuid(), gen_random_uuid(), 'memory', gen_random_uuid(), now() - p_created, now() - p_handled, p_prefix || p_n || '/f.jpg', now());
  select tests.obj('evidence', p_n || '/f.jpg', p_created) $f$;
select tests.obj('evidence', 'orphan-old/f.jpg', '2 days');
select tests.obj('evidence', 'orphan-new/f.jpg', '23 hours');
select tests.proof('open', '100 days', null);
select tests.proof('prefixed', '100 days', null, 'evidence/');
select tests.proof('handled31', '40 days', '31 days');
select tests.proof('handled29', '40 days', '29 days');
select tests.proof('old181', '181 days', null);
select is((select string_agg(split_part(name, '/', 1), ' ' order by name) from public.svc_dead_files(1000) where bucket = 'evidence'),
  'handled31 old181 orphan-old', 'evidence: orphans after a day, 30 days after handling, 180 days at most');
-- memories, doodles, voices: one old file for every place a path can be
select tests.obj(b, tests.path('c1','a',f), '8 days') from (values
  ('memories','memory.jpg'), ('doodles','doodle.jpg'), ('voices','voice.m4a'), ('memories','video.mp4'),
  ('memories','letters/letter.jpg'), ('memories','hunt-result.jpg'), ('memories','hunt-move.jpg'), ('memories','reported.jpg'),
  ('memories','unused.jpg'), ('doodles','unused-d.jpg'), ('voices','unused-v.m4a')) v(b, f);
select tests.obj('memories', tests.path('c1','a','recent.jpg'), '6 days');
select tests.obj('videos', tests.path('c1','a','unused.mp4'), '100 days');
select tests.obj('avatars', tests.id('a') || '/me.jpg', '100 days');
insert into public.memories (id, couple_id, user_id, kind, storage_path) values (gen_random_uuid(), tests.v('c1')::uuid, tests.id('a'), 'photo', tests.path('c1','a','memory.jpg'));
insert into public.doodles (id, couple_id, sender_id, recipient_id, kind, photo_path) values (gen_random_uuid(), tests.v('c1')::uuid, tests.id('a'), tests.id('b'), 'photo', tests.path('c1','a','doodle.jpg'));
insert into public.morning_voices (id, couple_id, sender_id, recipient_id, storage_path, duration_ms, deliver_after)
values (gen_random_uuid(), tests.v('c1')::uuid, tests.id('a'), tests.id('b'), tests.path('c1','a','voice.m4a'), 1000, now());
insert into public.videos (id, couple_id, sender_id, recipient_id, storage_path, duration_ms)
values (gen_random_uuid(), tests.v('c1')::uuid, tests.id('a'), tests.id('b'), tests.path('c1','a','video.mp4'), 5000);
insert into public.letters (id, couple_id, author_id, recipient_id, title, unlock_type) values ('59000000-0000-0000-0000-000000000701', tests.v('c1')::uuid, tests.id('a'), tests.id('b'), 'N', 'feeling');
insert into public.letter_bodies (letter_id, media_path) values ('59000000-0000-0000-0000-000000000701', tests.path('c1','a','letters/letter.jpg'));
insert into public.games (id, couple_id, kind, status, state, result, created_by)
values ('59000000-0000-0000-0000-000000000702', tests.v('c1')::uuid, 'hunt', 'done', '{}', jsonb_build_object('photo_path', tests.path('c1','a','hunt-result.jpg')), tests.id('b'));
insert into public.game_moves (game_id, couple_id, user_id, kind, payload)
values ('59000000-0000-0000-0000-000000000702', tests.v('c1')::uuid, tests.id('a'), 'photo', jsonb_build_object('path', tests.path('c1','a','hunt-move.jpg')));
insert into private.reports (id, couple_id, kind, item_id, bucket, object_path)
values (gen_random_uuid(), tests.v('c1')::uuid, 'memory', gen_random_uuid(), 'memories', tests.path('c1','a','reported.jpg'));
select results_eq($$select split_part(name, '/', 3) from public.svc_dead_files(1000) where bucket in ('memories','doodles','voices','videos','avatars') order by 1$$,
  $$values ('unused-d.jpg'), ('unused-v.m4a'), ('unused.jpg')$$, 'only old files that nothing uses');
select is((select count(*)::int from public.svc_dead_files(2)), 2, 'the limit holds');
select is((select name from public.svc_dead_files(1)), 'old181/f.jpg', 'oldest first');

-- account deletion
select tests.setv('del', array_to_string(public.svc_delete_user_content(tests.id('a')), ' '));
select ok(tests.v('del') like '%exports/' || tests.id('a') || '/fresh.json%', 'deletion takes the exports');
select ok(tests.v('del') like '%memory.jpg%' and tests.v('del') not like '%reported.jpg%', 'but leaves a file that waits for its copy');
select ok(tests.v('del') not like '%evidence/%', 'and no proof');

-- only the server
select ok(not has_function_privilege(r, f, 'execute'), r || ' cannot call ' || f)
  from unnest(array['anon','authenticated']) r,
       unnest(array['public.svc_claim_evidence(int)','public.svc_finish_evidence(uuid,text)','public.svc_dead_files(int)','public.svc_delete_user_content(uuid)']) f;
select ok(has_function_privilege('service_role', f, 'execute'), 'service_role calls ' || f)
  from unnest(array['public.svc_claim_evidence(int)','public.svc_finish_evidence(uuid,text)','public.svc_dead_files(int)']) f;
select tests.as_user('b');
select throws_ok($$select * from public.svc_dead_files()$$, '42501', null, 'a signed-in person is refused');
select throws_ok($$select * from private.used_paths$$, '42501', null, 'and cannot read the used paths');

-- ================================================ storage alert memory
select tests.as_admin();
select tests.wipe();
update private.storage_watch set alert = 'warning', emailed_alert = 'warning', emailed_at = now() - interval '2 hours';
select private.check_storage();
select ok((select alert is null and emailed_alert = 'warning' and emailed_at is not null from private.storage_watch), 'kept for a day after the alert goes');
update private.storage_watch set emailed_at = now() - interval '25 hours';
select private.check_storage();
select ok((select emailed_alert is null and emailed_at is null from private.storage_watch), 'then cleared');

select * from finish();
rollback;
