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
select plan(74);

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c']) c;
select tests.as_admin();
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);
-- everyone awake by default (sleep window disabled)
update public.profiles set sleep_start = '00:00', sleep_end = '00:00';

-- ===== letters
select tests.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.letters (id, couple_id, author_id, recipient_id, title, unlock_type, unlock_at) values
  ('a0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'open when sad', 'feeling', null),
  ('a0000000-0000-0000-0000-000000000002', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'anniversary', 'date', now() + interval '10 days'),
  ('a0000000-0000-0000-0000-000000000003', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'together', 'reunion', null),
  ('a0000000-0000-0000-0000-000000000004', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'past date', 'date', now() - interval '1 day');
insert into public.letter_bodies (letter_id, body, media_path) values
  ('a0000000-0000-0000-0000-000000000001', 'feeling body', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/letters/m1.jpg'),
  ('a0000000-0000-0000-0000-000000000002', 'date body', null),
  ('a0000000-0000-0000-0000-000000000003', 'reunion body', null),
  ('a0000000-0000-0000-0000-000000000004', 'past body', null);
select is((select count(*)::int from public.letter_bodies), 4, 'author always reads own bodies');
select throws_ok($$insert into public.letter_bodies (letter_id, body, media_path) values ('a0000000-0000-0000-0000-000000000001', 'x', 'other/path.jpg')$$, '42501', null, 'letter media path outside own letters folder rejected');
select tests.as_admin();
insert into storage.objects (bucket_id, name) values ('memories', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/letters/m1.jpg');
insert into storage.objects (bucket_id, name) values ('memories', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/plain.jpg');

select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.letters), 4, 'recipient sees envelopes');
select is((select count(*)::int from public.letter_bodies), 0, 'letter bodies hidden before unlock');
select is((select count(*)::int from storage.objects where name like '%/letters/%'), 0, 'letter media hidden before unlock');
select is((select count(*)::int from storage.objects where name like '%/plain.jpg'), 1, 'regular memories media still readable');
select throws_ok($$select public.open_letter('a0000000-0000-0000-0000-000000000002')$$, 'P0001', 'LETTER_LOCKED', 'date letter locked before unlock_at');
select throws_ok($$select public.open_letter('a0000000-0000-0000-0000-000000000003')$$, 'P0001', 'LETTER_LOCKED', 'reunion letter locked');
select lives_ok($$select public.open_letter('a0000000-0000-0000-0000-000000000001')$$, 'feeling letter openable any time');
select is((select body from public.letter_bodies), 'feeling body', 'body visible after open_letter (only the opened one)');
select is((select count(*)::int from storage.objects where name like '%/letters/%'), 1, 'letter media visible after open');
select lives_ok($$select public.open_letter('a0000000-0000-0000-0000-000000000004')$$, 'date letter openable after unlock_at');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.open_letter('a0000000-0000-0000-0000-000000000001')$$, 'P0001', 'NOT_RECIPIENT', 'author is not recipient');
select is((select count(*)::int from public.letter_bodies), 4, 'author still reads all');
select public.mark_together();
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.open_letter('a0000000-0000-0000-0000-000000000003')$$, 'P0001', 'LETTER_LOCKED', 'reunion needs both partners');
select public.mark_together();
select lives_ok($$select public.open_letter('a0000000-0000-0000-0000-000000000003')$$, 'reunion unlocks once both marked together');
select throws_ok($$update public.letters set opened_at = null$$, '42501', null, 'recipient cannot update letters directly');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000a' and kind = 'letter_opened'), 3, 'author notified on each open');

-- ===== outsider C
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.letters) + (select count(*)::int from public.letter_bodies)
          + (select count(*)::int from public.taps) + (select count(*)::int from public.heartbeats)
          + (select count(*)::int from public.tuck_ins) + (select count(*)::int from public.hand_holds), 0, 'C sees nothing (letters, bodies, taps, heartbeats, tuck-ins, holds)');
select is((select count(*)::int from storage.objects where name like '%/letters/%'), 0, 'C sees no letter media');
select throws_ok($$select public.send_tap(gen_random_uuid())$$, 'P0001', 'NOT_PAIRED', 'C cannot tap');
select throws_ok($$select public.open_letter('a0000000-0000-0000-0000-000000000001')$$, 'P0001', 'NOT_RECIPIENT', 'C cannot open letters');

-- ===== taps
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.send_tap('b0000000-0000-0000-0000-000000000001'), 1, 'first tap today = 1');
select is(public.send_tap('b0000000-0000-0000-0000-000000000002'), 2, 'second tap = 2');
select is(public.send_tap('b0000000-0000-0000-0000-000000000002'), 2, 'replayed client id is idempotent');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.taps), 2, 'partner sees taps');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'tap' and not silent), 1, 'only first tap alerts');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'tap' and silent and collapse_key = 'tap'), 1, 'later taps are silent');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'tap' and collapse_key = 'tap_refresh'), 1, 'the first tap also queues one tap_refresh');
insert into public.taps (id, couple_id, sender_id) select gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a' from generate_series(1, 198);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.send_tap(gen_random_uuid())$$, 'P0001', 'RATE_LIMITED', 'tap rate limit 200/day');
select throws_ok($$insert into public.taps (id, couple_id, sender_id) values (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a')$$, '42501', null, 'no direct tap inserts');

-- ===== heartbeats
select lives_ok($$select public.send_heartbeat('c0000000-0000-0000-0000-000000000001', '[{"t_ms":0,"dur_ms":100,"intensity":0.5},{"t_ms":10000,"dur_ms":2000,"intensity":1}]'::jsonb)$$, 'valid heartbeat');
select throws_ok($$select public.send_heartbeat(gen_random_uuid(), (select jsonb_agg(jsonb_build_object('t_ms', i, 'dur_ms', 10, 'intensity', 0.5)) from generate_series(0, 32) i))$$, 'P0001', 'INVALID_PATTERN', '33 events rejected');
select throws_ok($$select public.send_heartbeat(gen_random_uuid(), '[{"t_ms":0,"dur_ms":100,"intensity":1.5}]'::jsonb)$$, 'P0001', 'INVALID_PATTERN', 'intensity > 1 rejected');
select throws_ok($$select public.send_heartbeat(gen_random_uuid(), '[{"t_ms":10001,"dur_ms":100,"intensity":1}]'::jsonb)$$, 'P0001', 'INVALID_PATTERN', 't_ms > 10000 rejected');
select tests.as_admin();
select throws_ok($$insert into public.heartbeats (id, couple_id, sender_id, pattern) select gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', (select jsonb_agg(jsonb_build_object('t_ms', i, 'dur_ms', 10, 'intensity', 0.5)) from generate_series(0, 32) i)$$, '23514', null, 'CHECK constraint rejects 33 events');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.heartbeats), 1, 'partner sees heartbeat');

-- ===== tuck-ins
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.tuck_in(gen_random_uuid())$$, 'P0001', 'PARTNER_NOT_SLEEPING', 'partner awake');
select tests.as_admin();
update public.profiles set sleep_start = ((now() at time zone timezone)::time - interval '1 hour'), sleep_end = ((now() at time zone timezone)::time + interval '1 hour')
  where id = '00000000-0000-0000-0000-00000000000b';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.tuck_in('d0000000-0000-0000-0000-000000000001')$$, 'tuck in during partner sleep window');
select lives_ok($$select public.tuck_in('d0000000-0000-0000-0000-000000000001')$$, 'replayed tuck-in id is idempotent');
select throws_ok($$select public.tuck_in(gen_random_uuid())$$, 'P0001', 'ALREADY_TUCKED_IN', 'one tuck-in per night');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'tuck_in' and silent), 1, 'tuck-in is silent');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'tuck_in' and not silent), 0, 'tuck-in never alerts during sleep');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'digest' and sent_at is null), 1, 'digest queued for sleep_end');
-- vibe-based sleeping
insert into public.vibe_checkins (couple_id, user_id, vibe, created_at) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'sleeping', now() - interval '1 minute');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.tuck_in(gen_random_uuid())$$, 'tuck-in allowed when partner vibe is sleeping');

-- ===== widget tokens
select tests.setv('raw', public.mint_widget_token('device-1'));
select tests.as_admin();
select is((select count(*)::int from private.widget_tokens where token_hash = tests.v('raw')), 0, 'raw token is not stored');
select is((select count(*)::int from private.widget_tokens where token_hash = encode(extensions.digest(tests.v('raw'), 'sha256'), 'hex')), 1, 'sha256 hash is stored');
select tests.setv('hash', encode(extensions.digest(tests.v('raw'), 'sha256'), 'hex'));
select is((public.svc_widget_action(tests.v('hash'), 'tap', 'e0000000-0000-0000-0000-000000000001'))->>'today_count', '1', 'svc_widget_action tap works');
select is((public.svc_widget_action(tests.v('hash'), 'tap', 'e0000000-0000-0000-0000-000000000001'))->>'today_count', '1', 'svc_widget_action idempotent on client_id');
select throws_ok($$select public.svc_widget_action('nope', 'tap', gen_random_uuid())$$, 'P0001', 'INVALID_TOKEN', 'unknown hash');
select throws_ok($$select public.svc_widget_action(tests.v('hash'), 'bogus', gen_random_uuid())$$, 'P0001', 'INVALID_ACTION', 'unknown action');
update private.widget_tokens set expires_at = now() - interval '1 second' where token_hash = tests.v('hash');
select throws_ok($$select public.svc_widget_action(tests.v('hash'), 'tap', gen_random_uuid())$$, 'P0001', 'INVALID_TOKEN', 'expired token');
update private.widget_tokens set expires_at = now() + interval '1 day' where token_hash = tests.v('hash');
select ok(not has_function_privilege('authenticated', 'public.svc_widget_action(text,text,uuid)', 'execute')
          and not has_function_privilege('authenticated', 'public.svc_upsert_weather(uuid,text,numeric)', 'execute')
          and not has_function_privilege('authenticated', 'public.svc_weather_targets()', 'execute')
          and has_function_privilege('service_role', 'public.svc_widget_action(text,text,uuid)', 'execute'), 'svc_* not executable by authenticated');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.svc_widget_action('x', 'tap', gen_random_uuid())$$, '42501', null, 'authenticated cannot call svc_widget_action');
select public.revoke_widget_tokens();
select tests.as_admin();
select throws_ok($$select public.svc_widget_action(tests.v('hash'), 'tap', gen_random_uuid())$$, 'P0001', 'INVALID_TOKEN', 'revoked token rejected');

-- ===== weather
-- since 0068 weather is only stored for someone who has it on
update public.profiles set weather_lat = 35.7, weather_lon = 139.7 where id = '00000000-0000-0000-0000-00000000000a';
select public.svc_upsert_weather('00000000-0000-0000-0000-00000000000a', 'rain', 12.3);
select throws_ok($$select public.svc_upsert_weather('00000000-0000-0000-0000-00000000000a', 'meteor', 1)$$, 'P0001', 'INVALID_CONDITION', 'bad weather condition');
select is((select count(*)::int from public.svc_weather_targets() t where t.user_id::text like '00000000-0000-0000-0000-%'), 1, 'weather targets');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select condition from public.user_weather), 'rain', 'partner sees weather');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.user_weather), 0, 'outsider sees no weather');

-- ===== countdown
select tests.as_admin();
select is((select countdown_started_at from public.couples where id = tests.v('couple1')::uuid), null, 'countdown not started');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
update public.couples set next_visit_at = now() + interval '20 days', origin_city = 'Tokyo', destination_city = 'Berlin' where id = tests.v('couple1')::uuid;
select ok((select countdown_started_at is not null from public.couples where id = tests.v('couple1')::uuid), 'countdown_started_at set on next_visit_at change');
select is((select origin_city from public.couples where id = tests.v('couple1')::uuid), 'Tokyo', 'cities updatable');
select throws_ok($$update public.couples set countdown_started_at = now() where id = tests.v('couple1')::uuid$$, '42501', null, 'countdown_started_at not client-writable');

-- ===== Pro gating (lapse)
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$insert into public.hand_holds (couple_id, user_id, started_at, ended_at) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', now() - interval '2 minutes', now())$$, 'Pro: hand hold insert');
insert into public.letters (id, couple_id, author_id, recipient_id, title, unlock_type) values
  ('a0000000-0000-0000-0000-000000000009', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'last', 'feeling');
insert into public.letter_bodies (letter_id, body) values ('a0000000-0000-0000-0000-000000000009', 'last body');
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', false, null, 'couple_pro_monthly', 'app_store', 'normal', false);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$insert into public.hand_holds (couple_id, user_id, started_at, ended_at) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', now() - interval '2 minutes', now())$$, '42501', null, 'lapsed: hand holds gated');
select throws_ok($$insert into public.letters (couple_id, author_id, recipient_id, title, unlock_type) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'x', 'feeling')$$, '42501', null, 'lapsed: writing letters gated');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.open_letter('a0000000-0000-0000-0000-000000000009')$$, 'lapsed: opening received letters never gated');
select is((select body from public.letter_bodies where letter_id = 'a0000000-0000-0000-0000-000000000009'), 'last body', 'lapsed: reading opened letter');

-- ===== unpair revokes widget tokens
select tests.setv('raw2', public.mint_widget_token('device-2'));
select tests.as_admin();
select tests.setv('hash2', encode(extensions.digest(tests.v('raw2'), 'sha256'), 'hex'));
select is((public.svc_widget_action(tests.v('hash2'), 'tap', gen_random_uuid()))->>'today_count', '2', 'fresh token works');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.unpair_couple();
select tests.as_admin();
select throws_ok($$select public.svc_widget_action(tests.v('hash2'), 'tap', gen_random_uuid())$$, 'P0001', 'INVALID_TOKEN', 'token invalid after unpair');

-- ===== anon
select tests.as_anon();
select throws_ok($$select count(*) from public.taps$$, '42501', null, 'anon blocked from taps');
select throws_ok($$select count(*) from public.letters$$, '42501', null, 'anon blocked from letters');
select throws_ok($$select public.send_tap(gen_random_uuid())$$, '42501', null, 'anon cannot call send_tap');
select throws_ok($$select public.svc_widget_action('x', 'tap', gen_random_uuid())$$, '42501', null, 'anon cannot call svc_widget_action');

select * from finish();
rollback;
