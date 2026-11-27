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
select plan(301);

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c']) c;
select tests.as_admin();
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
-- everyone awake by default (fixture users only; never touch real profiles)
update public.profiles set sleep_start = '00:00', sleep_end = '00:00' where id::text like '00000000-0000-0000-0000-%';
-- Couple Pro: this suite tests the features, not the paywall (gates are covered in 09), so couple1 is Pro.
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);

select is((select count(*)::int from storage.buckets where id in ('voices','doodles') and not public), 2, 'voices and doodles buckets are private');

-- ===================================================================== 1. MORNING VOICE
-- recipient (B) has no sleep window: delivers immediately. Day ledger is fed.
delete from private.interaction_days where couple_id = tests.v('couple1')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.queue_morning_voice('b0000000-0000-0000-0000-000000000001', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v1.m4a', 5000), 'b0000000-0000-0000-0000-000000000001'::uuid, 'queue_morning_voice returns the client id');
select tests.as_admin();
select is((select count(*)::int from private.interaction_days where couple_id = tests.v('couple1')::uuid), 1, 'voice feeds interaction_days');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((select deliver_after = now() and released_at is not null from public.morning_voices where id = 'b0000000-0000-0000-0000-000000000001'), true, 'no sleep window: delivered and released immediately');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.morning_voices where id = 'b0000000-0000-0000-0000-000000000001'), 1, 'recipient reads a delivered voice');
select throws_ok($$select public.mark_voice_played('b0000000-0000-0000-0000-000000000002')$$, 'P0001', 'VOICE_NOT_FOUND', 'unknown voice cannot be marked played');
select lives_ok($$select public.mark_voice_played('b0000000-0000-0000-0000-000000000001')$$, 'recipient marks voice played');
select is((select played_at is not null from public.morning_voices where id = 'b0000000-0000-0000-0000-000000000001'), true, 'played_at stored');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.mark_voice_played('b0000000-0000-0000-0000-000000000001')$$, 'P0001', 'VOICE_NOT_FOUND', 'sender cannot mark own voice played');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.morning_voices), 0, 'outsider reads no voices');
select throws_ok($$select public.queue_morning_voice(gen_random_uuid(), 'x/y/z.m4a', 5000)$$, 'P0001', 'NOT_PAIRED', 'outsider cannot queue a voice');
select throws_ok($$select public.mark_voice_played('b0000000-0000-0000-0000-000000000001')$$, 'P0001', 'VOICE_NOT_FOUND', 'outsider cannot mark a voice played');

-- recipient with a sleep window in Tokyo: deliver_after = next 06:30 Tokyo time
select tests.as_admin();
update public.profiles set timezone = 'Asia/Tokyo', sleep_start = '22:00', sleep_end = '06:30' where id = '00000000-0000-0000-0000-00000000000b';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.queue_morning_voice('b0000000-0000-0000-0000-000000000002', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v2.m4a', 8000), 'b0000000-0000-0000-0000-000000000002'::uuid, 'second voice queued');
select is((select (deliver_after at time zone 'Asia/Tokyo')::time from public.morning_voices where id = 'b0000000-0000-0000-0000-000000000002'), '06:30'::time, 'deliver_after is the recipient sleep_end in the recipient timezone');
select ok((select deliver_after > now() and deliver_after <= now() + interval '24 hours' and released_at is null from public.morning_voices where id = 'b0000000-0000-0000-0000-000000000002'), 'deliver_after is the next sleep_end within 24 h, not yet released');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.morning_voices where id = 'b0000000-0000-0000-0000-000000000002'), 0, 'recipient cannot see an undelivered voice');
select throws_ok($$select public.mark_voice_played('b0000000-0000-0000-0000-000000000002')$$, 'P0001', 'VOICE_NOT_FOUND', 'undelivered voice cannot be marked played');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where kind = 'voice' and recipient_id = '00000000-0000-0000-0000-00000000000b' and payload ->> 'voice_id' = 'b0000000-0000-0000-0000-000000000002' and sent_at is null and deliver_after > now() and not silent), 1, 'one alert queued in the outbox at deliver_after');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.queue_morning_voice('b0000000-0000-0000-0000-000000000002', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v2.m4a', 8000), 'b0000000-0000-0000-0000-000000000002'::uuid, 'replay with the same client id returns the same id');
select is((select count(*)::int from public.morning_voices where sender_id = '00000000-0000-0000-0000-00000000000a' and released_at is null and superseded_at is null), 1, 'replay did not add a second queued voice');
select lives_ok($$select public.queue_morning_voice('b0000000-0000-0000-0000-000000000003', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v3.m4a', 9000)$$, 'a new voice replaces the queued one');
select is((select superseded_at is not null from public.morning_voices where id = 'b0000000-0000-0000-0000-000000000002'), true, 'previous queued voice marked superseded');
select is((select count(*)::int from public.morning_voices where sender_id = '00000000-0000-0000-0000-00000000000a' and released_at is null and superseded_at is null), 1, 'at most one undelivered voice per sender');
select tests.as_admin();
select is((select (select count(*)::int from public.notification_outbox where payload ->> 'voice_id' = 'b0000000-0000-0000-0000-000000000002' and sent_at is null) + (select count(*)::int from public.notification_outbox where payload ->> 'voice_id' = 'b0000000-0000-0000-0000-000000000003' and sent_at is null)), 1, 'superseded alert cancelled, replacement alert pending');

-- storage path policies (voices bucket)
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('voices', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v1.m4a'), ('voices', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v2.m4a'), ('voices', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v3.m4a')$$, 'sender uploads into own voices folder');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('voices', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000b/x.m4a')$$, '42501', null, 'sender cannot upload into partner voices folder');
select is((select count(*)::int from storage.objects where bucket_id = 'voices' and name like tests.v('couple1') || '/%'), 3, 'sender reads all own voice objects');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from storage.objects where bucket_id = 'voices'), 1, 'recipient reads only the delivered voice object');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('voices', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000c/x.m4a')$$, '42501', null, 'outsider cannot upload into couple voices folder');
select is((select count(*)::int from storage.objects where bucket_id = 'voices'), 0, 'outsider reads no voice objects');

-- release when due: voice becomes readable by the recipient (object too)
select tests.as_admin();
update public.morning_voices set deliver_after = now() - interval '1 minute' where id = 'b0000000-0000-0000-0000-000000000003';
select is(private.release_due_voices('00000000-0000-0000-0000-00000000000a'), 1, 'release_due_voices releases the due voice');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.morning_voices where id = 'b0000000-0000-0000-0000-000000000003'), 1, 'recipient reads the voice once due');
select is((select count(*)::int from storage.objects where bucket_id = 'voices'), 2, 'recipient now reads both delivered voice objects (superseded one stays hidden)');

-- validation (sender)
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.queue_morning_voice(gen_random_uuid(), tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/d.m4a', 499)$$, 'P0001', 'INVALID_DURATION', 'duration below 500 ms rejected');
select throws_ok($$select public.queue_morning_voice(gen_random_uuid(), tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/d.m4a', 30001)$$, 'P0001', 'INVALID_DURATION', 'duration above 30000 ms rejected');
select throws_ok($$select public.queue_morning_voice(gen_random_uuid(), tests.v('couple1') || '/00000000-0000-0000-0000-00000000000b/d.m4a', 1000)$$, 'P0001', 'INVALID_PATH', 'path in the partner folder rejected');
select throws_ok($$select public.queue_morning_voice(gen_random_uuid(), tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/d.mp3', 1000)$$, 'P0001', 'INVALID_PATH', 'non-m4a path rejected');
select lives_ok($$select public.queue_morning_voice('b0000000-0000-0000-0000-000000000004', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v4.m4a', 500)$$, 'duration 500 ms accepted');
select lives_ok($$select public.queue_morning_voice('b0000000-0000-0000-0000-000000000005', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v5.m4a', 30000)$$, 'duration 30000 ms accepted');
select is((select superseded_at is not null from public.morning_voices where id = 'b0000000-0000-0000-0000-000000000004'), true, 'v4 superseded by v5');
select tests.as_admin();
update public.profiles set timezone = 'UTC', sleep_start = '00:00', sleep_end = '00:00' where id = '00000000-0000-0000-0000-00000000000b';

-- ===================================================================== 2. GOOD TIME TO CALL
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.propose_call('c1000000-0000-0000-0000-000000000001', now() + interval '1 day', 'after dinner'), 'c1000000-0000-0000-0000-000000000001'::uuid, 'propose_call returns the client id');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.call_proposals where id = 'c1000000-0000-0000-0000-000000000001' and status = 'pending'), 1, 'partner sees the pending proposal');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.call_proposals), 0, 'outsider reads no call proposals');
select throws_ok($$select public.propose_call(gen_random_uuid(), now() + interval '1 day', null)$$, 'P0001', 'NOT_PAIRED', 'outsider cannot propose a call');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.propose_call(gen_random_uuid(), now() - interval '1 minute', null)$$, 'P0001', 'INVALID_TIME', 'past time rejected');
select throws_ok($$select public.propose_call(gen_random_uuid(), now(), null)$$, 'P0001', 'INVALID_TIME', 'time equal to now rejected');
select throws_ok($$select public.propose_call(gen_random_uuid(), now() + interval '14 days 1 minute', null)$$, 'P0001', 'INVALID_TIME', 'time beyond 14 days rejected');
select throws_ok($$select public.propose_call(gen_random_uuid(), now() + interval '1 day', repeat('n', 81))$$, 'P0001', 'INVALID_NOTE', 'note over 80 chars rejected');
select is(public.propose_call('c1000000-0000-0000-0000-000000000001', now() + interval '2 days', 'ignored on replay'), 'c1000000-0000-0000-0000-000000000001'::uuid, 'replay returns the same id');
select lives_ok($$select public.propose_call('c1000000-0000-0000-0000-000000000002', now() + interval '14 days', repeat('n', 80))$$, 'a new proposal (14 days, 80-char note) is accepted');
select is((select status from public.call_proposals where id = 'c1000000-0000-0000-0000-000000000001'), 'cancelled', 'new proposal cancels the previous pending one');
select is((select count(*)::int from public.call_proposals where proposer_id = '00000000-0000-0000-0000-00000000000a' and status = 'pending'), 1, 'one pending proposal per proposer');
select throws_ok($$select public.respond_call('c1000000-0000-0000-0000-000000000002', 'accepted')$$, 'P0001', 'NOT_RECIPIENT', 'proposer cannot respond to own proposal');
select throws_ok($$insert into public.call_proposals (id, couple_id, proposer_id, recipient_id, "at") values (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', now() + interval '1 day')$$, '42501', null, 'no direct proposal inserts');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.respond_call('c1000000-0000-0000-0000-000000000002', 'maybe')$$, 'P0001', 'INVALID_STATUS', 'invalid response status rejected');
select throws_ok($$select public.respond_call(gen_random_uuid(), 'accepted')$$, 'P0001', 'CALL_NOT_FOUND', 'unknown proposal');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$select public.respond_call('c1000000-0000-0000-0000-000000000002', 'accepted')$$, 'P0001', 'NOT_PAIRED', 'outsider cannot respond');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.respond_call('c1000000-0000-0000-0000-000000000002', 'accepted')$$, 'partner accepts');
select is((select status from public.call_proposals where id = 'c1000000-0000-0000-0000-000000000002'), 'accepted', 'status accepted');
select lives_ok($$select public.respond_call('c1000000-0000-0000-0000-000000000002', 'accepted')$$, 'accepting again is idempotent');
select throws_ok($$select public.respond_call('c1000000-0000-0000-0000-000000000002', 'declined')$$, 'P0001', 'NOT_PENDING', 'cannot decline after accepting');
select throws_ok($$select public.cancel_call('c1000000-0000-0000-0000-000000000002')$$, 'P0001', 'NOT_PROPOSER', 'only the proposer can cancel');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.cancel_call('c1000000-0000-0000-0000-000000000002')$$, 'proposer cancels an accepted call');
select is((select status from public.call_proposals where id = 'c1000000-0000-0000-0000-000000000002'), 'cancelled', 'status cancelled');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.respond_call('c1000000-0000-0000-0000-000000000002', 'declined')$$, 'P0001', 'NOT_PENDING', 'cannot respond to a cancelled proposal');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.propose_call('c1000000-0000-0000-0000-000000000003', now() + interval '1 hour', null)$$, 'third proposal accepted');
select tests.as_admin();
update public.call_proposals set "at" = now() - interval '1 hour' where id = 'c1000000-0000-0000-0000-000000000003';
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.respond_call('c1000000-0000-0000-0000-000000000003', 'accepted')$$, 'P0001', 'CALL_EXPIRED', 'cannot accept a proposal whose time has passed');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'call_proposal'), 4, 'partner was notified for each proposal and the cancelled accepted call');

-- ===================================================================== 3. WATCH TOGETHER
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.add_watch_item('a1000000-0000-0000-0000-000000000001', 'Spirited Away', 'subtitles on'), 'a1000000-0000-0000-0000-000000000001'::uuid, 'add_watch_item returns the client id');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.watch_items where id = 'a1000000-0000-0000-0000-000000000001'), 1, 'partner sees the watch item');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.watch_items), 0, 'outsider reads no watch items');
select throws_ok($$select public.add_watch_item(gen_random_uuid(), 'x', null)$$, 'P0001', 'NOT_PAIRED', 'outsider cannot add');
select throws_ok($$select public.update_watch_item('a1000000-0000-0000-0000-000000000001', 'watched')$$, 'P0001', 'NOT_PAIRED', 'outsider cannot update');
select throws_ok($$select public.remove_watch_item('a1000000-0000-0000-0000-000000000001')$$, 'P0001', 'NOT_PAIRED', 'outsider cannot remove');
select throws_ok($$select public.start_watch_countdown('a1000000-0000-0000-0000-000000000001')$$, 'P0001', 'NOT_PAIRED', 'outsider cannot start a countdown');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.add_watch_item(gen_random_uuid(), '   ', null)$$, 'P0001', 'INVALID_TITLE', 'blank title rejected');
select throws_ok($$select public.add_watch_item(gen_random_uuid(), repeat('t', 81), null)$$, 'P0001', 'INVALID_TITLE', 'title over 80 chars rejected');
select throws_ok($$select public.add_watch_item(gen_random_uuid(), 'x', repeat('n', 81))$$, 'P0001', 'INVALID_NOTE', 'note over 80 chars rejected');
select is(public.add_watch_item('a1000000-0000-0000-0000-000000000001', 'other title', null), 'a1000000-0000-0000-0000-000000000001'::uuid, 'replay returns the same id');
select is((select count(*)::int from public.watch_items where added_by = '00000000-0000-0000-0000-00000000000a'), 1, 'replay did not duplicate the item');
select lives_ok($$select public.add_watch_item('a1000000-0000-0000-0000-000000000002', 'Paddington 2', null)$$, 'second item added');
select is((select "position" from public.watch_items where id = 'a1000000-0000-0000-0000-000000000002'), 2, 'position increments per couple');
select throws_ok($$insert into public.watch_items (id, couple_id, added_by, title) values (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'x')$$, '42501', null, 'no direct watch inserts');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.update_watch_item('a1000000-0000-0000-0000-000000000001', 'watching')$$, 'partner updates status');
select is((select status from public.watch_items where id = 'a1000000-0000-0000-0000-000000000001'), 'watching', 'status stored');
select throws_ok($$select public.update_watch_item('a1000000-0000-0000-0000-000000000001', 'bogus')$$, 'P0001', 'INVALID_STATUS', 'invalid status rejected');
select throws_ok($$select public.update_watch_item('a1000000-0000-0000-0000-000000000001', null, repeat('n', 81))$$, 'P0001', 'INVALID_NOTE', 'update note over 80 chars rejected');
select throws_ok($$select public.update_watch_item('a1000000-0000-0000-0000-000000000001', null, null, -1)$$, 'P0001', 'INVALID_POSITION', 'negative position rejected');
select throws_ok($$select public.update_watch_item(gen_random_uuid(), 'queued')$$, 'P0001', 'WATCH_NOT_FOUND', 'unknown item');
select lives_ok($$select public.update_watch_item('a1000000-0000-0000-0000-000000000001', null, '', 7)$$, 'empty note clears, position set');
select is((select note is null and "position" = 7 from public.watch_items where id = 'a1000000-0000-0000-0000-000000000001'), true, 'note cleared and position updated');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.start_watch_countdown('a1000000-0000-0000-0000-000000000002'), now() + interval '5 seconds', 'countdown starts_at is server now + 5 s');
select is((select status from public.watch_items where id = 'a1000000-0000-0000-0000-000000000002'), 'watching', 'countdown sets status watching');
select throws_ok($$select public.start_watch_countdown(gen_random_uuid())$$, 'P0001', 'WATCH_NOT_FOUND', 'countdown on unknown item');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.remove_watch_item('a1000000-0000-0000-0000-000000000002')$$, 'partner removes an item');
select is((select count(*)::int from public.watch_items where id = 'a1000000-0000-0000-0000-000000000002'), 0, 'item removed');
select throws_ok($$select public.remove_watch_item('a1000000-0000-0000-0000-000000000002')$$, 'P0001', 'WATCH_NOT_FOUND', 'removing again is WATCH_NOT_FOUND');
-- rate limit: 30 adds/day and 30 countdowns/day per user (A has added 2 and started 1)
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.add_watch_item(gen_random_uuid(), 'bulk ' || g, null) from generate_series(1, 28) g;
select throws_ok($$select public.add_watch_item(gen_random_uuid(), 'one too many', null)$$, 'P0001', 'RATE_LIMITED', '31st add of the day rate limited');
select public.start_watch_countdown('a1000000-0000-0000-0000-000000000001') from generate_series(1, 29);
select throws_ok($$select public.start_watch_countdown('a1000000-0000-0000-0000-000000000001')$$, 'P0001', 'RATE_LIMITED', '31st countdown of the day rate limited');

-- ===================================================================== 4. RITUALS
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$select public.start_ritual(gen_random_uuid(), 'tea')$$, 'P0001', 'NOT_PAIRED', 'outsider cannot start a ritual');
select throws_ok($$select public.join_ritual(gen_random_uuid())$$, 'P0001', 'NOT_PAIRED', 'outsider cannot join');
select throws_ok($$select public.end_ritual(gen_random_uuid())$$, 'P0001', 'NOT_PAIRED', 'outsider cannot end');
select tests.as_admin();
delete from private.interaction_days where couple_id = tests.v('couple1')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.start_ritual(gen_random_uuid(), 'bogus')$$, 'P0001', 'INVALID_KIND', 'unknown ritual kind rejected');
select is(public.start_ritual('e1000000-0000-0000-0000-000000000001', 'tea'), 'e1000000-0000-0000-0000-000000000001'::uuid, 'start_ritual returns the client id');
select tests.as_admin();
select is((select count(*)::int from private.interaction_days where couple_id = tests.v('couple1')::uuid), 1, 'ritual feeds interaction_days');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.start_ritual('e1000000-0000-0000-0000-000000000001', 'tea'), 'e1000000-0000-0000-0000-000000000001'::uuid, 'replay returns the same id');
select throws_ok($$select public.start_ritual(gen_random_uuid(), 'cook')$$, 'P0001', 'RITUAL_OPEN', 'a different kind while one is open is rejected');
select throws_ok($$select public.join_ritual('e1000000-0000-0000-0000-000000000001')$$, 'P0001', 'NOT_PARTNER', 'starter cannot join own session');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(public.start_ritual('e1000000-0000-0000-0000-000000000002', 'tea'), 'e1000000-0000-0000-0000-000000000001'::uuid, 'same kind returns the existing open session');
select throws_ok($$select public.join_ritual(gen_random_uuid())$$, 'P0001', 'RITUAL_NOT_FOUND', 'unknown session');
select lives_ok($$select public.join_ritual('e1000000-0000-0000-0000-000000000001')$$, 'partner joins');
select is((select joined_by from public.ritual_sessions where id = 'e1000000-0000-0000-0000-000000000001'), '00000000-0000-0000-0000-00000000000b'::uuid, 'joined_by stored');
select lives_ok($$select public.join_ritual('e1000000-0000-0000-0000-000000000001')$$, 'joining again is idempotent');
select throws_ok($$insert into public.ritual_sessions (id, couple_id, kind, started_by) values (gen_random_uuid(), tests.v('couple1')::uuid, 'tea', '00000000-0000-0000-0000-00000000000b')$$, '42501', null, 'no direct ritual inserts');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.ritual_sessions), 0, 'outsider reads no ritual sessions');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.end_ritual('e1000000-0000-0000-0000-000000000001')$$, 'partner ends a session joined for less than 60 s');
select is((select ended_at is not null from public.ritual_sessions where id = 'e1000000-0000-0000-0000-000000000001'), true, 'ended_at set');
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid and reason = 'ritual'), 0, 'no cargo for a session shorter than 60 s');
select lives_ok($$select public.end_ritual('e1000000-0000-0000-0000-000000000001')$$, 'ending again is idempotent');
select throws_ok($$select public.join_ritual('e1000000-0000-0000-0000-000000000001')$$, 'P0001', 'RITUAL_ENDED', 'cannot join an ended session');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.start_ritual('e1000000-0000-0000-0000-000000000005', 'moon')$$, 'a new session can start after the last ended');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.join_ritual('e1000000-0000-0000-0000-000000000005')$$, 'partner joins the moon session');
select tests.as_admin();
update public.ritual_sessions set joined_at = now() - interval '2 minutes' where id = 'e1000000-0000-0000-0000-000000000005';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.end_ritual('e1000000-0000-0000-0000-000000000005')$$, 'starter ends a session joined for over 60 s');
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid and reason = 'ritual'), 1, 'cargo awarded for the ended joined session');
select is((select kind from public.cargo_items where couple_id = tests.v('couple1')::uuid and reason = 'ritual'), 'moon_charm', 'moon ritual awards a moon_charm');
select lives_ok($$select public.end_ritual('e1000000-0000-0000-0000-000000000005')$$, 'ending the awarded session again is a no-op');
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid and reason = 'ritual'), 1, 'cargo awarded only once per session');
select lives_ok($$select public.start_ritual('e1000000-0000-0000-0000-000000000006', 'song')$$, 'solo song session starts');
select lives_ok($$select public.end_ritual('e1000000-0000-0000-0000-000000000006')$$, 'solo session ends');
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid and reason = 'ritual'), 1, 'no cargo for a session the partner never joined');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'ritual'), 3, 'partner was notified for each started session');

-- ===================================================================== 5. SECRET MISSIONS
select cmp_ok((select count(*)::int from public.mission_catalog), '>=', 40, 'mission catalog seeded with at least 40 missions');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('ma', (select mission_id::text from public.get_my_mission()));
select is((select week_start from public.get_my_mission()), date_trunc('week', now() at time zone 'UTC')::date, 'week_start is the ISO Monday in the user timezone');
select is((select mission_id::text from public.get_my_mission()), tests.v('ma'), 'the same mission is returned all week');
select is((select count(*)::int from public.user_missions where user_id = '00000000-0000-0000-0000-00000000000a'), 1, 'owner reads own mission row');
select throws_ok($$insert into public.user_missions (user_id, couple_id, week_start, mission_id) values ('00000000-0000-0000-0000-00000000000a', tests.v('couple1')::uuid, current_date, (select id from public.mission_catalog limit 1))$$, '42501', null, 'no direct mission inserts');
select throws_ok($$select count(*) from public.mission_catalog$$, '42501', null, 'mission catalog not client-readable');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.user_missions where user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'partner cannot read the mission row');
select is((select assigned from public.get_partner_mission_status()), true, 'partner status shows a mission is assigned');
select is((select done_at is null from public.get_partner_mission_status()), true, 'partner status shows not done yet');
select is((select count(*)::int from pg_catalog.pg_proc p where p.proname = 'get_partner_mission_status' and pg_get_function_result(p.oid) not like '%mission_id%' and pg_get_function_result(p.oid) not like '%body%'), 1, 'partner status exposes neither mission id nor text');
select throws_ok($$select public.complete_mission()$$, 'P0001', 'NO_MISSION', 'cannot complete a mission that was never assigned');
select lives_ok($$select * from public.get_my_mission()$$, 'partner gets their own mission');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$select * from public.get_my_mission()$$, 'P0001', 'NOT_PAIRED', 'outsider has no mission');
select throws_ok($$select public.complete_mission()$$, 'P0001', 'NOT_PAIRED', 'outsider cannot complete');
select is((select count(*)::int from public.user_missions), 0, 'outsider reads no mission rows');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select isnt((select mission_id::text from public.swap_mission()), tests.v('ma'), 'swap returns a different mission');
select lives_ok($$select * from public.swap_mission()$$, 'second swap allowed');
select is((select swaps from public.get_my_mission()), 2, 'two swaps recorded');
select throws_ok($$select * from public.swap_mission()$$, 'P0001', 'SWAP_LIMIT', 'third swap rejected');
select tests.as_admin();
delete from private.interaction_days where couple_id = tests.v('couple1')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.complete_mission()$$, 'owner completes the mission');
select tests.as_admin();
select is((select count(*)::int from private.interaction_days where couple_id = tests.v('couple1')::uuid), 1, 'mission completion feeds interaction_days');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.complete_mission()$$, 'completing again is idempotent');
select throws_ok($$select * from public.swap_mission()$$, 'P0001', 'MISSION_DONE', 'cannot swap a completed mission');
select tests.setv('ma2', (select mission_id::text from public.get_my_mission()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select done_at is not null from public.get_partner_mission_status()), true, 'partner sees the mission is done');
-- next week: a fresh mission, not the one just done
select tests.as_admin();
update public.user_missions set week_start = week_start - 7 where user_id = '00000000-0000-0000-0000-00000000000a';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select isnt((select mission_id::text from public.get_my_mission()), tests.v('ma2'), 'new week assigns a different, not recently used mission');
select is((select count(*)::int from public.user_missions where user_id = '00000000-0000-0000-0000-00000000000a'), 2, 'one row per week');

-- ===================================================================== 6. WISHLIST
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.set_likes_profile('{"shirt":"M","shoe":"42"}'::jsonb, 'flowers', 'museum, then noodles')$$, 'owner sets likes profile');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select always_yes from public.likes_profile where user_id = '00000000-0000-0000-0000-00000000000a'), 'flowers', 'partner reads the likes profile');
select throws_ok($$update public.likes_profile set always_yes = 'x' where user_id = '00000000-0000-0000-0000-00000000000a'$$, '42501', null, 'partner cannot write the likes profile');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.likes_profile where user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'outsider cannot read the likes profile');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$insert into public.likes_profile (user_id) values ('00000000-0000-0000-0000-00000000000a')$$, '42501', null, 'no direct likes_profile writes');
select throws_ok($$select public.set_likes_profile('[]'::jsonb, null, null)$$, 'P0001', 'INVALID_SIZES', 'sizes must be an object');
select throws_ok($$select public.set_likes_profile((select jsonb_object_agg('k' || g, 'v') from generate_series(1, 13) g), null, null)$$, 'P0001', 'INVALID_SIZES', 'more than 12 size keys rejected');
select throws_ok($$select public.set_likes_profile(jsonb_build_object('k', repeat('x', 21)), null, null)$$, 'P0001', 'INVALID_SIZES', 'size value over 20 chars rejected');
select throws_ok($$select public.set_likes_profile(jsonb_build_object(repeat('k', 21), 'v'), null, null)$$, 'P0001', 'INVALID_SIZES', 'size key over 20 chars rejected');
select throws_ok($$select public.set_likes_profile('{"k":5}'::jsonb, null, null)$$, 'P0001', 'INVALID_SIZES', 'non-string size value rejected');
select throws_ok($$select public.set_likes_profile('{}'::jsonb, repeat('a', 201), null)$$, 'P0001', 'INVALID_TEXT', 'always_yes over 200 chars rejected');
select throws_ok($$select public.set_likes_profile('{}'::jsonb, null, repeat('a', 201))$$, 'P0001', 'INVALID_TEXT', 'ideal_date over 200 chars rejected');
select lives_ok($$select public.set_likes_profile((select jsonb_object_agg('k' || g, repeat('v', 20)) from generate_series(1, 12) g), repeat('a', 200), repeat('b', 200))$$, 'boundary values accepted');
-- wish items: owner writes directly, claims are hidden from the owner
select lives_ok($$insert into public.wish_items (id, owner_id, couple_id, "text") values ('f1000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', tests.v('couple1')::uuid, 'a tin of good tea'), ('f1000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', tests.v('couple1')::uuid, 'wool socks')$$, 'owner inserts wish items');
select throws_ok($$insert into public.wish_items (owner_id, couple_id, "text") values ('00000000-0000-0000-0000-00000000000a', tests.v('couple1')::uuid, '')$$, '23514', null, 'empty wish text rejected');
select throws_ok($$insert into public.wish_items (owner_id, couple_id, "text") values ('00000000-0000-0000-0000-00000000000a', tests.v('couple1')::uuid, repeat('w', 121))$$, '23514', null, 'wish text over 120 chars rejected');
select lives_ok($$update public.wish_items set "text" = 'a tin of very good tea' where id = 'f1000000-0000-0000-0000-000000000001'$$, 'owner edits own wish');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$insert into public.wish_items (owner_id, couple_id, "text") values ('00000000-0000-0000-0000-00000000000a', tests.v('couple1')::uuid, 'forged')$$, '42501', null, 'partner cannot insert into the owner list');
select is((select count(*)::int from public.wish_items where owner_id = '00000000-0000-0000-0000-00000000000a'), 2, 'partner reads the owner wishes');
select is(tests.rows_affected($$update public.wish_items set "text" = 'hijack' where id = 'f1000000-0000-0000-0000-000000000001'$$), 0, 'partner cannot edit owner wishes');
select is(tests.rows_affected($$delete from public.wish_items where id = 'f1000000-0000-0000-0000-000000000001'$$), 0, 'partner cannot delete owner wishes');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$insert into public.wish_items (owner_id, couple_id, "text") values ('00000000-0000-0000-0000-00000000000c', tests.v('couple1')::uuid, 'sneaky')$$, '42501', null, 'outsider cannot insert into the couple');
select is((select count(*)::int from public.wish_items), 0, 'outsider reads no wishes');
select throws_ok($$select public.claim_wish('f1000000-0000-0000-0000-000000000001')$$, 'P0001', 'NOT_PAIRED', 'outsider cannot claim');
select throws_ok($$select * from public.get_wish_items('00000000-0000-0000-0000-00000000000a')$$, 'P0001', 'NOT_PAIRED', 'outsider cannot list wishes');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.claim_wish('f1000000-0000-0000-0000-000000000001')$$, 'partner claims a wish');
select lives_ok($$select public.claim_wish('f1000000-0000-0000-0000-000000000001')$$, 'claiming again is a no-op');
select throws_ok($$select public.claim_wish(gen_random_uuid())$$, 'P0001', 'WISH_NOT_FOUND', 'unknown wish');
select is((select claimed_by_me from public.get_wish_items('00000000-0000-0000-0000-00000000000a') where id = 'f1000000-0000-0000-0000-000000000001'), true, 'claimer sees claimed_by_me');
select is((select claimed_by_me from public.get_wish_items('00000000-0000-0000-0000-00000000000a') where id = 'f1000000-0000-0000-0000-000000000002'), false, 'unclaimed wish shows false');
select throws_ok($$select * from public.get_wish_items('00000000-0000-0000-0000-00000000000c')$$, 'P0001', 'NOT_PARTNER', 'cannot list a stranger''s wishes');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from public.get_wish_items('00000000-0000-0000-0000-00000000000a')), 2, 'owner lists own wishes');
select is((select count(*)::int from public.get_wish_items('00000000-0000-0000-0000-00000000000a') where claimed_by_me), 0, 'owner learns nothing about claims');
select is((select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'wish_items' and column_name like 'claim%'), 0, 'wish_items has no claim columns');
select throws_ok($$select count(*) from private.wish_claims$$, '42501', null, 'claims table is not readable by clients');
select throws_ok($$select public.claim_wish('f1000000-0000-0000-0000-000000000001')$$, 'P0001', 'CANNOT_CLAIM_OWN', 'owner cannot claim own wish');
select throws_ok($$select public.unclaim_wish('f1000000-0000-0000-0000-000000000001')$$, 'P0001', 'CANNOT_CLAIM_OWN', 'owner cannot unclaim');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.unclaim_wish('f1000000-0000-0000-0000-000000000001')$$, 'claimer unclaims');
select is((select claimed_by_me from public.get_wish_items('00000000-0000-0000-0000-00000000000a') where id = 'f1000000-0000-0000-0000-000000000001'), false, 'claim removed');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(tests.rows_affected($$delete from public.wish_items where id = 'f1000000-0000-0000-0000-000000000002'$$), 1, 'owner deletes own wish');
do $$ begin
  for i in 1..99 loop
    insert into public.wish_items (owner_id, couple_id, "text")
    values ('00000000-0000-0000-0000-00000000000a', tests.v('couple1')::uuid, 'bulk ' || i);
  end loop;
end $$;
select throws_ok($$insert into public.wish_items (owner_id, couple_id, "text") values ('00000000-0000-0000-0000-00000000000a', tests.v('couple1')::uuid, 'the 101st')$$, 'P0001', 'WISH_LIMIT', 'more than 100 wishes per owner rejected');

-- ===================================================================== 7. SLEEP SESSIONS
select tests.as_admin();
delete from private.interaction_days where couple_id = tests.v('couple1')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.log_sleep_session('51000000-0000-0000-0000-000000000001', now() - interval '2 hours', now() - interval '1 hour', true), '51000000-0000-0000-0000-000000000001'::uuid, 'log_sleep_session returns the client id');
select tests.as_admin();
select is((select count(*)::int from private.interaction_days where couple_id = tests.v('couple1')::uuid), 1, 'sleep session feeds interaction_days');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.log_sleep_session('51000000-0000-0000-0000-000000000001', now() - interval '5 hours', now() - interval '4 hours', false), '51000000-0000-0000-0000-000000000001'::uuid, 'replay returns the same id');
select is((select count(*)::int from public.sleep_sessions where started_by = '00000000-0000-0000-0000-00000000000a'), 1, 'replay did not duplicate');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.sleep_sessions where id = '51000000-0000-0000-0000-000000000001'), 1, 'partner reads the sleep session');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.sleep_sessions), 0, 'outsider reads no sleep sessions');
select throws_ok($$select public.log_sleep_session(gen_random_uuid(), now() - interval '1 hour', now() - interval '2 hours', true)$$, 'P0001', 'NOT_PAIRED', 'outsider cannot log a session');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.log_sleep_session(gen_random_uuid(), now() - interval '1 hour', now() - interval '2 hours', true)$$, 'P0001', 'INVALID_SESSION', 'end before start rejected');
select throws_ok($$select public.log_sleep_session(gen_random_uuid(), now() - interval '20 hours', now() - interval '1 hour', true)$$, 'P0001', 'INVALID_SESSION', 'session over 16 h rejected');
select throws_ok($$select public.log_sleep_session(gen_random_uuid(), now() - interval '1 hour', now() + interval '10 minutes', true)$$, 'P0001', 'INVALID_SESSION', 'end in the future rejected');
select throws_ok($$select public.log_sleep_session(gen_random_uuid(), now() - interval '60 hours', now() - interval '59 hours', true)$$, 'P0001', 'INVALID_SESSION', 'session older than 48 h rejected');
select throws_ok($$insert into public.sleep_sessions (id, couple_id, started_by, started_at, ended_at) values (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', now() - interval '2 hours', now() - interval '1 hour')$$, '42501', null, 'no direct sleep_sessions inserts');
select public.log_sleep_session(gen_random_uuid(), now() - interval '3 hours', now() - interval '2 hours', false) from generate_series(1, 9);
select throws_ok($$select public.log_sleep_session(gen_random_uuid(), now() - interval '3 hours', now() - interval '2 hours', false)$$, 'P0001', 'RATE_LIMITED', '11th session of the day rate limited');

-- ===================================================================== 8. DOODLES
select tests.as_admin();
delete from private.interaction_days where couple_id = tests.v('couple1')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.send_doodle('d0000000-0000-0000-0000-000000000001', 'svg', '{"strokes":[{"color":"sky","width":4,"points":[[0.1,0.2],[0.5,0.5]]}],"fills":[{"x":0.5,"y":0.5,"color":"mint"}]}'::jsonb, null, 'hi'), 'd0000000-0000-0000-0000-000000000001'::uuid, 'send_doodle returns the client id');
select tests.as_admin();
select is((select count(*)::int from private.interaction_days where couple_id = tests.v('couple1')::uuid), 1, 'doodle feeds interaction_days');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'doodle' and silent and title is null and body is null and payload ->> 'doodle_id' = 'd0000000-0000-0000-0000-000000000001'), 1, 'doodle push is a silent data-only outbox row');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.send_doodle('d0000000-0000-0000-0000-000000000001', 'svg', '{"strokes":[{"color":"sky","width":4,"points":[[0.1,0.2]]}]}'::jsonb, null, null), 'd0000000-0000-0000-0000-000000000001'::uuid, 'replay returns the same id');
select is((select count(*)::int from public.doodles where sender_id = '00000000-0000-0000-0000-00000000000a'), 1, 'replay did not duplicate the doodle');
select lives_ok($$select public.send_doodle('d0000000-0000-0000-0000-000000000002', 'svg', '{"strokes":[{"color":"rose","width":2,"points":[[0,0],[1,1]]}]}'::jsonb, null, null)$$, 'stroke-only doodle accepted');
select is((select count(*)::int from public.latest_doodle_for_me()), 0, 'sender has no incoming doodle');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select id from public.latest_doodle_for_me()), 'd0000000-0000-0000-0000-000000000002'::uuid, 'latest_doodle_for_me returns the newest doodle');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.doodles), 0, 'outsider reads no doodles');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[{"color":"sky","width":4,"points":[[0.1,0.2]]}]}'::jsonb, null, null)$$, 'P0001', 'NOT_PAIRED', 'outsider cannot send a doodle');
select throws_ok($$select * from public.latest_doodle_for_me()$$, 'P0001', 'NOT_PAIRED', 'outsider has no latest doodle');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'gif', null, null, null)$$, 'P0001', 'INVALID_KIND', 'unknown kind rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', null, null, null)$$, 'P0001', 'INVALID_SVG', 'missing svg rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', jsonb_build_object('strokes', (select jsonb_agg(jsonb_build_object('color', 'rose', 'width', 3, 'points', jsonb_build_array(jsonb_build_array(0.5, 0.5)))) from generate_series(1, 201))), null, null)$$, 'P0001', 'INVALID_SVG', '201 strokes rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', jsonb_build_object('strokes', jsonb_build_array(jsonb_build_object('color', 'rose', 'width', 3, 'points', (select jsonb_agg(jsonb_build_array(0.5, 0.5)) from generate_series(1, 501))))), null, null)$$, 'P0001', 'INVALID_SVG', '501 points rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[{"color":"red","width":4,"points":[[0.1,0.2]]}]}'::jsonb, null, null)$$, 'P0001', 'INVALID_SVG', 'color outside the palette rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[{"color":"sky","width":1,"points":[[0.1,0.2]]}]}'::jsonb, null, null)$$, 'P0001', 'INVALID_SVG', 'width 1 rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[{"color":"sky","width":25,"points":[[0.1,0.2]]}]}'::jsonb, null, null)$$, 'P0001', 'INVALID_SVG', 'width 25 rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[{"color":"sky","width":4,"points":[[1.5,0.2]]}]}'::jsonb, null, null)$$, 'P0001', 'INVALID_SVG', 'coordinate above 1 rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[{"color":"sky","width":4,"points":[[0.1]]}]}'::jsonb, null, null)$$, 'P0001', 'INVALID_SVG', 'point with one coordinate rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[{"color":"sky","width":4,"points":[]}]}'::jsonb, null, null)$$, 'P0001', 'INVALID_SVG', 'stroke without points rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', jsonb_build_object('strokes', '[]'::jsonb, 'fills', (select jsonb_agg(jsonb_build_object('x', 0.5, 'y', 0.5, 'color', 'mint')) from generate_series(1, 21))), null, null)$$, 'P0001', 'INVALID_SVG', '21 fills rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[],"fills":[{"x":0.5,"y":0.5}]}'::jsonb, null, null)$$, 'P0001', 'INVALID_SVG', 'fill without color rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[]}'::jsonb, null, null)$$, 'P0001', 'INVALID_SVG', 'empty drawing rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '[]'::jsonb, null, null)$$, 'P0001', 'INVALID_SVG', 'non-object svg rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[{"color":"sky","width":4,"points":[[0.1,0.2]]}],"script":"x"}'::jsonb, null, null)$$, 'P0001', 'INVALID_SVG', 'unknown top-level key rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[{"color":"sky","width":4,"points":[[0.1,0.2]]}]}'::jsonb, null, repeat('c', 81))$$, 'P0001', 'INVALID_CAPTION', 'caption over 80 chars rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'photo', null, null, null)$$, 'P0001', 'INVALID_PATH', 'photo without path rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'photo', null, tests.v('couple1') || '/00000000-0000-0000-0000-00000000000b/p.jpg', null)$$, 'P0001', 'INVALID_PATH', 'photo path in the partner folder rejected');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'photo', null, tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/../p.jpg', null)$$, 'P0001', 'INVALID_PATH', 'path traversal rejected');
select lives_ok($$select public.send_doodle(gen_random_uuid(), 'svg', jsonb_build_object('strokes', (select jsonb_agg(jsonb_build_object('color', 'rose', 'width', 24, 'points', jsonb_build_array(jsonb_build_array(0, 1)))) from generate_series(1, 200))), null, null)$$, '200 strokes at width 24 accepted');
select lives_ok($$select public.send_doodle(gen_random_uuid(), 'svg', jsonb_build_object('strokes', jsonb_build_array(jsonb_build_object('color', 'blush', 'width', 2, 'points', (select jsonb_agg(jsonb_build_array(0.5, 0.5)) from generate_series(1, 500)))), 'fills', (select jsonb_agg(jsonb_build_object('x', 0, 'y', 1, 'color', 'butter')) from generate_series(1, 20))), null, null)$$, '500 points and 20 fills accepted');
select lives_ok($$select public.send_doodle('d0000000-0000-0000-0000-000000000003', 'photo', null, tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/d3.jpg', 'a photo')$$, 'photo doodle accepted');
-- rate limit: 50/day (5 sent so far)
select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[{"color":"sky","width":4,"points":[[0.1,0.2]]}]}'::jsonb, null, null) from generate_series(1, 45);
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[{"color":"sky","width":4,"points":[[0.1,0.2]]}]}'::jsonb, null, null)$$, 'P0001', 'RATE_LIMITED', '51st doodle of the day rate limited');
select is(public.send_doodle('d0000000-0000-0000-0000-000000000001', 'svg', null, null, null), 'd0000000-0000-0000-0000-000000000001'::uuid, 'replay still succeeds at the limit');
select throws_ok($$insert into public.doodles (id, couple_id, sender_id, recipient_id, kind, svg) values (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'svg', '{"strokes":[{"color":"sky","width":4,"points":[[0.1,0.2]]}]}'::jsonb)$$, '42501', null, 'no direct doodle inserts');
-- storage path policies (doodles bucket)
select lives_ok($$insert into storage.objects (bucket_id, name) values ('doodles', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/d3.jpg')$$, 'sender uploads into own doodles folder');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('doodles', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000b/x.jpg')$$, '42501', null, 'sender cannot upload into partner doodles folder');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from storage.objects where bucket_id = 'doodles'), 1, 'partner reads the doodle photo');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('doodles', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000c/x.jpg')$$, '42501', null, 'outsider cannot upload into couple doodles folder');
select is((select count(*)::int from storage.objects where bucket_id = 'doodles'), 0, 'outsider reads no doodle photos');

-- ===================================================================== outbox kinds
select tests.as_admin();
select lives_ok($$insert into public.notification_outbox (recipient_id, kind) values ('00000000-0000-0000-0000-00000000000a', 'voice'), ('00000000-0000-0000-0000-00000000000a', 'call_proposal'), ('00000000-0000-0000-0000-00000000000a', 'doodle'), ('00000000-0000-0000-0000-00000000000a', 'ritual'), ('00000000-0000-0000-0000-00000000000a', 'game_round')$$, 'outbox accepts the new kinds and keeps the old ones');
select throws_ok($$insert into public.notification_outbox (recipient_id, kind) values ('00000000-0000-0000-0000-00000000000a', 'bogus')$$, '23514', null, 'outbox still rejects unknown kinds');

-- ===================================================================== unpair / archive / delete account
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select private.release_due_voices()$$, '42501', null, 'clients cannot call private.release_due_voices');
select public.unpair_couple();
select throws_ok($$select public.queue_morning_voice(gen_random_uuid(), 'x/y/z.m4a', 5000)$$, 'P0001', 'NOT_PAIRED', 'after unpair: no voice');
select throws_ok($$select public.propose_call(gen_random_uuid(), now() + interval '1 day', null)$$, 'P0001', 'NOT_PAIRED', 'after unpair: no call proposal');
select throws_ok($$select public.add_watch_item(gen_random_uuid(), 'x', null)$$, 'P0001', 'NOT_PAIRED', 'after unpair: no watch item');
select throws_ok($$select public.start_ritual(gen_random_uuid(), 'tea')$$, 'P0001', 'NOT_PAIRED', 'after unpair: no ritual');
select throws_ok($$select * from public.get_my_mission()$$, 'P0001', 'NOT_PAIRED', 'after unpair: no mission');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{"strokes":[{"color":"sky","width":4,"points":[[0.1,0.2]]}]}'::jsonb, null, null)$$, 'P0001', 'NOT_PAIRED', 'after unpair: no doodle');
select cmp_ok((select count(*)::int from public.doodles where sender_id = '00000000-0000-0000-0000-00000000000a'), '>', 0, 'archived couple stays readable inside the 30-day window');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.morning_voices where id = 'b0000000-0000-0000-0000-000000000001'), 1, 'partner still reads delivered voices in the archive window');
select tests.as_admin();
select ok('voices/' || tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v1.m4a' = any (public.svc_delete_user_content('00000000-0000-0000-0000-00000000000a')), 'svc_delete_user_content returns the user voice paths');
select is((select count(*)::int from public.morning_voices where sender_id = '00000000-0000-0000-0000-00000000000a'), 0, 'svc_delete_user_content removes authored voices');
select is((select count(*)::int from public.doodles where sender_id = '00000000-0000-0000-0000-00000000000a'), 0, 'svc_delete_user_content removes authored doodles');
select is((select count(*)::int from public.wish_items where owner_id = '00000000-0000-0000-0000-00000000000a') + (select count(*)::int from public.likes_profile where user_id = '00000000-0000-0000-0000-00000000000a') + (select count(*)::int from public.user_missions where user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'svc_delete_user_content removes wishes, likes and missions');

-- ===================================================================== anon blocked
select tests.as_anon();
select throws_ok($$select count(*) from public.morning_voices$$, '42501', null, 'anon blocked from morning_voices');
select throws_ok($$select count(*) from public.call_proposals$$, '42501', null, 'anon blocked from call_proposals');
select throws_ok($$select count(*) from public.watch_items$$, '42501', null, 'anon blocked from watch_items');
select throws_ok($$select count(*) from public.ritual_sessions$$, '42501', null, 'anon blocked from ritual_sessions');
select throws_ok($$select count(*) from public.mission_catalog$$, '42501', null, 'anon blocked from mission_catalog');
select throws_ok($$select count(*) from public.user_missions$$, '42501', null, 'anon blocked from user_missions');
select throws_ok($$select count(*) from public.likes_profile$$, '42501', null, 'anon blocked from likes_profile');
select throws_ok($$select count(*) from public.wish_items$$, '42501', null, 'anon blocked from wish_items');
select throws_ok($$select count(*) from public.sleep_sessions$$, '42501', null, 'anon blocked from sleep_sessions');
select throws_ok($$select count(*) from public.doodles$$, '42501', null, 'anon blocked from doodles');
select throws_ok($$select public.queue_morning_voice(gen_random_uuid(), 'x', 1000)$$, '42501', null, 'anon cannot queue_morning_voice');
select throws_ok($$select public.mark_voice_played(gen_random_uuid())$$, '42501', null, 'anon cannot mark_voice_played');
select throws_ok($$select public.propose_call(gen_random_uuid(), now() + interval '1 hour', null)$$, '42501', null, 'anon cannot propose_call');
select throws_ok($$select public.respond_call(gen_random_uuid(), 'accepted')$$, '42501', null, 'anon cannot respond_call');
select throws_ok($$select public.cancel_call(gen_random_uuid())$$, '42501', null, 'anon cannot cancel_call');
select throws_ok($$select public.add_watch_item(gen_random_uuid(), 'x', null)$$, '42501', null, 'anon cannot add_watch_item');
select throws_ok($$select public.update_watch_item(gen_random_uuid(), 'queued', null, null)$$, '42501', null, 'anon cannot update_watch_item');
select throws_ok($$select public.remove_watch_item(gen_random_uuid())$$, '42501', null, 'anon cannot remove_watch_item');
select throws_ok($$select public.start_watch_countdown(gen_random_uuid())$$, '42501', null, 'anon cannot start_watch_countdown');
select throws_ok($$select public.start_ritual(gen_random_uuid(), 'tea')$$, '42501', null, 'anon cannot start_ritual');
select throws_ok($$select public.join_ritual(gen_random_uuid())$$, '42501', null, 'anon cannot join_ritual');
select throws_ok($$select public.end_ritual(gen_random_uuid())$$, '42501', null, 'anon cannot end_ritual');
select throws_ok($$select * from public.get_my_mission()$$, '42501', null, 'anon cannot get_my_mission');
select throws_ok($$select * from public.swap_mission()$$, '42501', null, 'anon cannot swap_mission');
select throws_ok($$select public.complete_mission()$$, '42501', null, 'anon cannot complete_mission');
select throws_ok($$select * from public.get_partner_mission_status()$$, '42501', null, 'anon cannot get_partner_mission_status');
select throws_ok($$select public.set_likes_profile('{}'::jsonb, null, null)$$, '42501', null, 'anon cannot set_likes_profile');
select throws_ok($$select * from public.get_wish_items(gen_random_uuid())$$, '42501', null, 'anon cannot get_wish_items');
select throws_ok($$select public.claim_wish(gen_random_uuid())$$, '42501', null, 'anon cannot claim_wish');
select throws_ok($$select public.unclaim_wish(gen_random_uuid())$$, '42501', null, 'anon cannot unclaim_wish');
select throws_ok($$select public.log_sleep_session(gen_random_uuid(), now() - interval '2 hours', now() - interval '1 hour', false)$$, '42501', null, 'anon cannot log_sleep_session');
select throws_ok($$select public.send_doodle(gen_random_uuid(), 'svg', '{}'::jsonb, null, null)$$, '42501', null, 'anon cannot send_doodle');
select throws_ok($$select * from public.latest_doodle_for_me()$$, '42501', null, 'anon cannot latest_doodle_for_me');
select is((select count(*)::int from storage.objects where bucket_id in ('voices', 'doodles')), 0, 'anon sees no voices or doodles objects');

select * from finish();
rollback;
