-- Security fixes batch 1 (migration 20261128000017_security_fixes.sql)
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


select plan(68);

select tests.mkuser(('00000000-0000-0000-0014-0000000000'||c)::uuid, 'sec14_'||c)
  from unnest(array['a1','b1','c1','d1','e1','f1','a2','b2','a3']) c;

-- pairs: P1 a1+b1 (A-02), P2 c1+d1 (caps, replay, A-08), P3 e1+f1 (A-01); a2/b2 push tokens; a3 alone (C-19)
select tests.as_user('00000000-0000-0000-0014-0000000000a1');
select tests.setv('codeP1', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0014-0000000000b1');
select tests.setv('P1', public.join_couple_by_code(tests.v('codeP1'))::text);
select tests.as_user('00000000-0000-0000-0014-0000000000c1');
select tests.setv('codeP2', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0014-0000000000d1');
select tests.setv('P2', public.join_couple_by_code(tests.v('codeP2'))::text);
select tests.as_user('00000000-0000-0000-0014-0000000000e1');
select tests.setv('codeP3', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0014-0000000000f1');
select tests.setv('P3', public.join_couple_by_code(tests.v('codeP3'))::text);
select tests.as_admin();

-- ================================================================ A-01
select throws_ok($$insert into public.memories (couple_id, user_id, kind, storage_path) values (tests.v('P3')::uuid, '00000000-0000-0000-0014-0000000000e1', 'photo', tests.v('P3') || '/00000000-0000-0000-0014-0000000000f1/theirs.jpg')$$,
  '23514', null, 'A-01: memories.storage_path in the partner folder is rejected');
select throws_ok($$insert into public.memories (couple_id, user_id, kind, storage_path) values (tests.v('P3')::uuid, '00000000-0000-0000-0014-0000000000e1', 'photo', tests.v('P3') || '/00000000-0000-0000-0014-0000000000e1/../00000000-0000-0000-0014-0000000000f1/t.jpg')$$,
  '23514', null, 'A-01: memories.storage_path with .. is rejected');
select lives_ok($$insert into public.memories (couple_id, user_id, kind, storage_path) values (tests.v('P3')::uuid, '00000000-0000-0000-0014-0000000000e1', 'photo', tests.v('P3') || '/00000000-0000-0000-0014-0000000000e1/own.jpg')$$,
  'A-01: memories.storage_path in the own folder is accepted');
select throws_ok($$update public.profiles set avatar_path = '00000000-0000-0000-0014-0000000000f1/av.jpg' where id = '00000000-0000-0000-0014-0000000000e1'$$,
  '23514', null, 'A-01: avatar_path in the partner folder is rejected');
select throws_ok($$update public.profiles set avatar_path = '/00000000-0000-0000-0014-0000000000e1/av.jpg' where id = '00000000-0000-0000-0014-0000000000e1'$$,
  '23514', null, 'A-01: avatar_path with a leading slash is rejected');
update public.profiles set avatar_path = '00000000-0000-0000-0014-0000000000e1/av.jpg' where id = '00000000-0000-0000-0014-0000000000e1';
insert into storage.objects (bucket_id, name) values
  ('memories', tests.v('P3') || '/00000000-0000-0000-0014-0000000000e1/own.jpg'),
  ('memories', tests.v('P3') || '/00000000-0000-0000-0014-0000000000f1/theirs.jpg'),
  ('avatars', '00000000-0000-0000-0014-0000000000e1/av.jpg');
select tests.setv('delPaths', (select array_to_string(public.svc_delete_user_content('00000000-0000-0000-0014-0000000000e1'), ',')));
select ok(position('memories/' || tests.v('P3') || '/00000000-0000-0000-0014-0000000000e1/own.jpg' in tests.v('delPaths')) > 0,
  'A-01: svc_delete_user_content lists the own memory object');
select ok(position('avatars/00000000-0000-0000-0014-0000000000e1/av.jpg' in tests.v('delPaths')) > 0,
  'A-01: svc_delete_user_content lists the own avatar object');
select ok(position('00000000-0000-0000-0014-0000000000f1' in tests.v('delPaths')) = 0,
  'A-01: svc_delete_user_content never lists a path from the partner folder');

-- ================================================================ A-03
select tests.as_user('00000000-0000-0000-0014-0000000000a2');
select lives_ok($$select public.register_push_token('ExponentPushToken[sec14shared]', 'ios')$$, 'A-03: a2 registers a token');
select tests.as_user('00000000-0000-0000-0014-0000000000b2');
select lives_ok($$select public.register_push_token('ExponentPushToken[sec14shared]', 'android')$$, 'A-03: b2 registers the same device token');
select is((select count(*)::int from public.push_tokens where token = 'ExponentPushToken[sec14shared]'), 1, 'A-03: the token exists once');
select tests.as_user('00000000-0000-0000-0014-0000000000a2');
select is((select count(*)::int from public.push_tokens where token = 'ExponentPushToken[sec14shared]'), 0, 'A-03: a2 no longer has the token');
select tests.as_admin();
select is((select user_id from public.push_tokens where token = 'ExponentPushToken[sec14shared]'), '00000000-0000-0000-0014-0000000000b2'::uuid, 'A-03: the token moved to b2');
select tests.as_user('00000000-0000-0000-0014-0000000000b2');
select throws_ok($$insert into public.push_tokens (user_id, token, platform) values ('00000000-0000-0000-0014-0000000000b2', 'ExponentPushToken[direct]', 'ios')$$,
  '42501', null, 'A-03: direct client insert on push_tokens is denied');
select throws_ok($$update public.push_tokens set platform = 'ios' where user_id = '00000000-0000-0000-0014-0000000000b2'$$,
  '42501', null, 'A-03: direct client update on push_tokens is denied');
select throws_ok($$select public.register_push_token('ExponentPushToken[sec14bad]', 'windows')$$, 'P0001', 'INVALID_PLATFORM', 'A-03: platform must be ios or android');
select throws_ok($$select public.register_push_token('short', 'ios')$$, 'P0001', 'INVALID_TOKEN', 'A-03: token length is validated');
select is(tests.rows_affected($$delete from public.push_tokens where token = 'ExponentPushToken[sec14shared]'$$), 1, 'A-03: owner can still delete own token');
select tests.as_admin();
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'push_tokens_token_uq'), 'A-03: unique index on token');

-- ================================================================ A-02 (ADR-023)
insert into public.vibe_checkins (couple_id, user_id, vibe) values
  (tests.v('P1')::uuid, '00000000-0000-0000-0014-0000000000a1', 'busy'),
  (tests.v('P1')::uuid, '00000000-0000-0000-0014-0000000000b1', 'busy');
insert into public.sleep_sessions (id, couple_id, started_by, started_at, ended_at) values
  ('14000000-0000-0000-0000-0000000000a1', tests.v('P1')::uuid, '00000000-0000-0000-0014-0000000000a1', now() - interval '9 hours', now() - interval '1 hour'),
  ('14000000-0000-0000-0000-0000000000b1', tests.v('P1')::uuid, '00000000-0000-0000-0014-0000000000b1', now() - interval '9 hours', now() - interval '1 hour');
insert into public.taps (id, couple_id, sender_id) values
  ('14000000-0000-0000-0000-0000000000a2', tests.v('P1')::uuid, '00000000-0000-0000-0014-0000000000a1'),
  ('14000000-0000-0000-0000-0000000000b2', tests.v('P1')::uuid, '00000000-0000-0000-0014-0000000000b1');
insert into public.heartbeats (id, couple_id, sender_id, pattern) values
  ('14000000-0000-0000-0000-0000000000a3', tests.v('P1')::uuid, '00000000-0000-0000-0014-0000000000a1', '[{"t_ms":0,"dur_ms":100,"intensity":0.5}]'::jsonb),
  ('14000000-0000-0000-0000-0000000000b3', tests.v('P1')::uuid, '00000000-0000-0000-0014-0000000000b1', '[{"t_ms":0,"dur_ms":100,"intensity":0.5}]'::jsonb);
insert into public.letters (id, couple_id, author_id, recipient_id, title, unlock_type) values
  ('14000000-0000-0000-0000-0000000000a4', tests.v('P1')::uuid, '00000000-0000-0000-0014-0000000000a1', '00000000-0000-0000-0014-0000000000b1', 'from a', 'feeling'),
  ('14000000-0000-0000-0000-0000000000b4', tests.v('P1')::uuid, '00000000-0000-0000-0014-0000000000b1', '00000000-0000-0000-0014-0000000000a1', 'from b', 'feeling');
insert into public.memories (couple_id, user_id, kind, storage_path)
  values (tests.v('P1')::uuid, '00000000-0000-0000-0014-0000000000a1', 'photo', tests.v('P1') || '/00000000-0000-0000-0014-0000000000a1/m.jpg');

select tests.as_user('00000000-0000-0000-0014-0000000000b1');
select is((select count(*)::int from public.vibe_checkins where couple_id = tests.v('P1')::uuid), 2, 'A-02: active couple, b1 reads both vibes (unchanged)');
select is((select count(*)::int from public.letters where couple_id = tests.v('P1')::uuid), 2, 'A-02: active couple, b1 reads both letters (unchanged)');
select tests.as_user('00000000-0000-0000-0014-0000000000a1');
select public.unpair_couple();

select tests.as_user('00000000-0000-0000-0014-0000000000b1');
select is((select count(*)::int from public.vibe_checkins where couple_id = tests.v('P1')::uuid), 1, 'A-02: archived, b1 reads only their own vibe_checkins');
select is((select count(*)::int from public.vibe_checkins where user_id = '00000000-0000-0000-0014-0000000000a1'), 0, 'A-02: archived, b1 cannot read a1 vibe note');
select is((select count(*)::int from public.sleep_sessions where couple_id = tests.v('P1')::uuid), 1, 'A-02: archived, b1 reads only their own sleep_sessions');
select is((select count(*)::int from public.taps where couple_id = tests.v('P1')::uuid), 1, 'A-02: archived, b1 reads only their own taps');
select is((select count(*)::int from public.heartbeats where couple_id = tests.v('P1')::uuid), 1, 'A-02: archived, b1 reads only their own heartbeats');
select is((select count(*)::int from public.letters where couple_id = tests.v('P1')::uuid), 1, 'A-02: archived, b1 reads only the letter they wrote');
select is((select count(*)::int from public.letters where id = '14000000-0000-0000-0000-0000000000a4'), 0, 'A-02: archived, the ex-partner letter is not readable');
select throws_ok($$select public.open_letter('14000000-0000-0000-0000-0000000000a4')$$, 'P0001', 'NOT_RECIPIENT', 'A-02: open_letter rejects an archived couple');
select is((select count(*)::int from public.memories where couple_id = tests.v('P1')::uuid), 1, 'A-02: archived, shared memories stay readable by b1');
select is((select count(*)::int from public.couples where id = tests.v('P1')::uuid), 1, 'A-02: archived couple row stays readable');
select tests.as_user('00000000-0000-0000-0014-0000000000a1');
select is((select count(*)::int from public.vibe_checkins where couple_id = tests.v('P1')::uuid), 1, 'A-02: archived, a1 reads only their own vibes');
select is((select count(*)::int from public.memories where couple_id = tests.v('P1')::uuid), 1, 'A-02: archived, a1 still reads the shared memory');
select tests.as_admin();

-- ================================================================ A-06
select tests.as_user('00000000-0000-0000-0014-0000000000c1');
select is(public.send_tap('14000000-0000-0000-0000-0000000000c1'), 1, 'A-06: c1 taps');
select is(public.send_tap('14000000-0000-0000-0000-0000000000c1'), 1, 'A-06: c1 replaying their own tap id is still idempotent');
select public.send_hug('14000000-0000-0000-0000-0000000000c2');
select public.send_heartbeat('14000000-0000-0000-0000-0000000000c3', '[{"t_ms":0,"dur_ms":100,"intensity":0.5}]'::jsonb);
select public.propose_call('14000000-0000-0000-0000-0000000000c4', now() + interval '1 day', null);
select public.log_sleep_session('14000000-0000-0000-0000-0000000000c5', now() - interval '9 hours', now() - interval '1 hour', false);
select public.add_watch_item('14000000-0000-0000-0000-0000000000c6', 'A film');
select tests.as_user('00000000-0000-0000-0014-0000000000d1');
select throws_ok($$select public.send_tap('14000000-0000-0000-0000-0000000000c1')$$, 'P0001', 'ID_CONFLICT', 'A-06: do_tap with a foreign id raises');
select throws_ok($$select public.send_hug('14000000-0000-0000-0000-0000000000c2')$$, 'P0001', 'ID_CONFLICT', 'A-06: send_hug with a foreign id raises');
select throws_ok($$select public.send_heartbeat('14000000-0000-0000-0000-0000000000c3', '[{"t_ms":0,"dur_ms":100,"intensity":0.5}]'::jsonb)$$, 'P0001', 'ID_CONFLICT', 'A-06: send_heartbeat with a foreign id raises');
select throws_ok($$select public.propose_call('14000000-0000-0000-0000-0000000000c4', now() + interval '1 day', null)$$, 'P0001', 'ID_CONFLICT', 'A-06: propose_call with a foreign id raises');
select throws_ok($$select public.log_sleep_session('14000000-0000-0000-0000-0000000000c5', now() - interval '9 hours', now() - interval '1 hour', false)$$, 'P0001', 'ID_CONFLICT', 'A-06: log_sleep_session with a foreign id raises');
select throws_ok($$select public.add_watch_item('14000000-0000-0000-0000-0000000000c6', 'A film')$$, 'P0001', 'ID_CONFLICT', 'A-06: add_watch_item with a foreign id raises');
select tests.as_admin();

-- ================================================================ A-08
select tests.as_user('00000000-0000-0000-0014-0000000000c1');
select throws_ok($$update public.couples set version = 99 where id = tests.v('P2')::uuid$$, '42501', null, 'A-08: client cannot write couples.version');
select lives_ok($$update public.couples set reunion_title = 'Soon' where id = tests.v('P2')::uuid$$, 'A-08: other couple columns stay writable');
select tests.as_admin();

-- ================================================================ A-04
insert into public.vibe_checkins (couple_id, user_id, vibe)
  select tests.v('P2')::uuid, '00000000-0000-0000-0014-0000000000c1', 'busy' from generate_series(1, 100);
select tests.as_user('00000000-0000-0000-0014-0000000000d1');
select is((select count(*)::int from public.vibe_checkins where user_id = '00000000-0000-0000-0014-0000000000c1' and couple_id = tests.v('P2')::uuid), 100, 'A-02: active couple, d1 still reads the partner vibes');
select tests.as_user('00000000-0000-0000-0014-0000000000c1');
select throws_ok($$insert into public.vibe_checkins (couple_id, user_id, vibe) values (tests.v('P2')::uuid, '00000000-0000-0000-0014-0000000000c1', 'busy')$$,
  'P0001', 'RATE_LIMITED', 'A-04: 101st vibe check-in in 24 h is rate limited');
select tests.as_user('00000000-0000-0000-0014-0000000000d1');
select lives_ok($$insert into public.vibe_checkins (couple_id, user_id, vibe) values (tests.v('P2')::uuid, '00000000-0000-0000-0014-0000000000d1', 'ready_to_call')$$, 'A-04: the cap is per user');
select lives_ok($$insert into public.vibe_checkins (couple_id, user_id, vibe) values (tests.v('P2')::uuid, '00000000-0000-0000-0014-0000000000d1', 'ready_to_call')$$, 'A-04: a second ready_to_call is still saved');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0014-0000000000c1' and kind = 'vibe_urgent' and payload ->> 'user_id' = '00000000-0000-0000-0014-0000000000d1'), 1,
  'A-04: only one urgent notification per sender and recipient in 10 minutes');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0014-0000000000c1' and kind = 'vibe' and payload ->> 'vibe' = 'ready_to_call'), 1,
  'A-04: the throttled ready_to_call goes out as an ordinary vibe');
insert into public.heartbeats (id, couple_id, sender_id, pattern)
  select gen_random_uuid(), tests.v('P2')::uuid, '00000000-0000-0000-0014-0000000000c1', '[{"t_ms":0,"dur_ms":100,"intensity":0.5}]'::jsonb from generate_series(1, 200);
select tests.as_user('00000000-0000-0000-0014-0000000000c1');
select throws_ok($$select public.send_heartbeat('14000000-0000-0000-0000-0000000000c9', '[{"t_ms":0,"dur_ms":100,"intensity":0.5}]'::jsonb)$$,
  'P0001', 'RATE_LIMITED', 'A-04: send_heartbeat is capped at 200 per 24 h');
select tests.as_admin();

-- ================================================================ A-05
select throws_ok($$insert into public.vault_items (couple_id, created_by, kind, title, body) values (tests.v('P2')::uuid, '00000000-0000-0000-0014-0000000000c1', 'bucket', 't', repeat('x', 2001))$$,
  '23514', null, 'A-05: vault_items.body over 2000 characters is rejected');
select lives_ok($$insert into public.vault_items (couple_id, created_by, kind, title, body) values (tests.v('P2')::uuid, '00000000-0000-0000-0014-0000000000c1', 'bucket', 't', repeat('x', 2000))$$,
  'A-05: vault_items.body of 2000 characters is accepted');
insert into storage.objects (bucket_id, name)
  select 'avatars', '00000000-0000-0000-0014-0000000000c1/a' || i || '.jpg' from generate_series(1, 20) i;
select tests.as_user('00000000-0000-0000-0014-0000000000c1');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0014-0000000000c1/over.jpg')$$,
  '42501', null, 'A-05: 21st avatar upload in 24 h is rejected');
select tests.as_user('00000000-0000-0000-0014-0000000000d1');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0014-0000000000d1/a.jpg')$$,
  'A-05: the avatar quota is per user');
select tests.as_admin();

-- ================================================================ B-04
select tests.as_user('00000000-0000-0000-0014-0000000000d1');
select public.mint_widget_token('dev' || i) from generate_series(1, 7) i;
select tests.as_admin();
select is((select count(*)::int from private.widget_tokens where user_id = '00000000-0000-0000-0014-0000000000d1' and revoked_at is null), 5, 'B-04: 7 mints leave 5 active tokens');
select is((select count(*)::int from private.widget_tokens where user_id = '00000000-0000-0000-0014-0000000000d1' and device_id = 'dev7' and revoked_at is null), 1, 'B-04: the newest token stays active');
select is((select count(*)::int from private.widget_tokens where user_id = '00000000-0000-0000-0014-0000000000d1' and device_id = 'dev1' and revoked_at is null), 0, 'B-04: the oldest token was revoked');

-- ================================================================ C-14
insert into public.revenuecat_webhook_events (event_id, status, attempts) values ('sec14-e1', 'failed', 1), ('sec14-e2', 'failed', 1);
select is((select count(*)::int from public.svc_pending_webhook_events(10) where event_id like 'sec14-%'), 2, 'C-14: pending webhook events are claimed');
select is((select count(*)::int from public.svc_pending_webhook_events(10) where event_id like 'sec14-%'), 0, 'C-14: a claimed webhook event is not handed out again');
insert into public.notification_outbox (id, recipient_id, kind, payload, silent)
  values ('14000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0014-0000000000c1', 'entitlement_refresh', '{}'::jsonb, true);
select is((select count(*)::int from public.svc_claim_entitlement_refreshes(10)), 1, 'C-14: entitlement refresh claimed');
select is((select count(*)::int from public.svc_claim_entitlement_refreshes(10)), 0, 'C-14: a claimed refresh is not claimed twice');
select public.svc_release_entitlement_refresh(array['14000000-0000-0000-0000-0000000000e1']::uuid[]);
select is((select count(*)::int from public.svc_claim_entitlement_refreshes(10)), 1, 'C-14: a released refresh is claimed again');
select is((select attempts from public.notification_outbox where id = '14000000-0000-0000-0000-0000000000e1'), 1, 'C-14: release counts the failed attempt');
insert into public.notification_outbox (id, recipient_id, kind, title, body, payload, silent, attempts) values
  ('14000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0014-0000000000c1', 'vibe', 't', 'b', '{}'::jsonb, false, 0),
  ('14000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0014-0000000000c1', 'vibe', 't', 'b', '{}'::jsonb, false, 6);
select tests.setv('claimedDue', (select string_agg(id::text, ',') from public.svc_claim_due_notifications(1000)));
select ok(position('14000000-0000-0000-0000-0000000000f1' in tests.v('claimedDue')) > 0, 'C-14: a fresh notification is claimed');
select ok(position('14000000-0000-0000-0000-0000000000f2' in coalesce(tests.v('claimedDue'), '')) = 0, 'C-14: a notification with 6 attempts is no longer claimed');
select is((select attempts from public.notification_outbox where id = '14000000-0000-0000-0000-0000000000f1'), 1, 'C-14: each claim counts as an attempt');

-- ================================================================ C-19
select tests.as_user('00000000-0000-0000-0014-0000000000a3');
select tests.setv('codeI', (select invite_code from public.create_invite()));
select is((select invite_code from public.create_invite()), tests.v('codeI'), 'C-19: a second create_invite returns the same invite');
select tests.as_admin();

-- ================================================================ C-21
insert into public.watch_items (id, couple_id, added_by, title, "position")
  select gen_random_uuid(), tests.v('P2')::uuid, '00000000-0000-0000-0014-0000000000c1', 'x', i from generate_series(2, 500) i;
select tests.as_user('00000000-0000-0000-0014-0000000000c1');
select throws_ok($$select public.add_watch_item('14000000-0000-0000-0000-0000000000c7', 'One too many')$$, 'P0001', 'LIST_FULL', 'C-21: the per-couple watch list is capped at 500');
select tests.as_admin();

select * from finish();
rollback;
