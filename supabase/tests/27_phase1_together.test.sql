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
select plan(34);

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c']) c;
select tests.as_admin();
update public.profiles set sleep_start = '00:00', sleep_end = '00:00' where id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();

-- ===== Our soundtrack
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.send_song('00000000-0000-0000-0000-0000000005a1', 'spotify', 'https://open.spotify.com/track/abc123', 'Golden Hour', 'JVKE', 'https://i.scdn.co/image/ab67', 'train to Porto')$$, 'first song of the day is free');
select lives_ok($$select public.send_song('00000000-0000-0000-0000-0000000005a1', 'spotify', 'https://open.spotify.com/track/abc123', 'Golden Hour', 'JVKE', null, null)$$, 'replay of the same id is fine');
select throws_ok($$select public.send_song('00000000-0000-0000-0000-0000000005a2', 'youtube', 'https://youtu.be/dQw4w9WgXcQ', 'Song two', null, null, null)$$, 'P0001', 'PRO_REQUIRED', 'second song the same day needs Pro');
select throws_ok($$select public.send_song('00000000-0000-0000-0000-0000000005a3', 'spotify', 'http://open.spotify.com/track/x', 'x', null, null, null)$$, 'P0001', 'INVALID_URL', 'plain http rejected');
select throws_ok($$select public.send_song('00000000-0000-0000-0000-0000000005a3', 'spotify', 'https://youtu.be/dQw4w9WgXcQ', 'x', null, null, null)$$, 'P0001', 'INVALID_URL', 'provider must match the link');
select throws_ok($$select public.send_song('00000000-0000-0000-0000-0000000005a3', 'apple', 'https://music.apple.com/us/album/x/1?i=2', 'x', null, 'https://evil.example/pixel.png', null)$$, 'P0001', 'INVALID_ART', 'artwork only from provider CDNs');
select tests.as_admin();
update public.couples set is_premium = true where id = tests.v('couple1')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.send_song('00000000-0000-0000-0000-0000000005a2', 'youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Song two', 'Rick Astley', 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', null)$$, 'Pro sends more than one a day');
select tests.as_admin();
update public.couples set is_premium = false where id = tests.v('couple1')::uuid;
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'song' and not silent), 2, 'partner gets a song notification for each new song (not the replay)');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'song' and silent), 2, 'awake partner also gets a silent song push to refresh the widget');
update public.profiles set sleep_start = '00:00', sleep_end = '23:59' where id = '00000000-0000-0000-0000-00000000000b';
update public.couples set is_premium = true where id = tests.v('couple1')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.send_song('00000000-0000-0000-0000-0000000005a4', 'spotify', 'https://open.spotify.com/track/zzz', 'Night song', null, null, null);
select tests.as_admin();
update public.couples set is_premium = false where id = tests.v('couple1')::uuid;
update public.profiles set sleep_start = '00:00', sleep_end = '00:00' where id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'song' and silent), 3, 'asleep partner gets exactly one silent song push (no extra widget row)');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'song' and not silent), 2, 'asleep partner gets no new visible song alert');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.songs), 3, 'partner reads all three songs');
select throws_ok($$insert into public.songs (id, couple_id, sender_id, recipient_id, provider, url, title) values (gen_random_uuid(), '$$ || tests.v('couple1') || $$', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', 'spotify', 'https://open.spotify.com/x', 't')$$, '42501', null, 'no direct inserts');
select lives_ok($$select public.mark_song('00000000-0000-0000-0000-0000000005a1', 'opened')$$, 'recipient marks a song opened');
select isnt((select opened_at from public.songs where id = '00000000-0000-0000-0000-0000000005a1'), null, 'opened_at set');
select throws_ok($$select public.mark_song('00000000-0000-0000-0000-0000000005a1', 'shred')$$, 'P0001', 'INVALID_ACTION', 'unknown action rejected');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.mark_song('00000000-0000-0000-0000-0000000005a1', 'loved')$$, 'P0001', 'SONG_NOT_FOUND', 'sender cannot mark their own song');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.songs), 0, 'outsider reads no songs');

-- ===== Study room
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.start_focus('00000000-0000-0000-0000-0000000f0ca1', 25, 'Thesis', false)$$, '25 minutes is free');
select throws_ok($$select public.start_focus('00000000-0000-0000-0000-0000000f0ca2', 50, null, false)$$, 'P0001', 'PRO_REQUIRED', 'other lengths need Pro');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(public.start_focus('00000000-0000-0000-0000-0000000f0cb1', 90, 'tax return', false, '00000000-0000-0000-0000-0000000f0ca1'),
          (select ends_at from public.focus_sessions where id = '00000000-0000-0000-0000-0000000f0ca1'), 'joining takes the partner''s end time (length ignored, free)');
select throws_ok($$select public.start_focus('00000000-0000-0000-0000-0000000f0cb2', 25, null, false, '00000000-0000-0000-0000-0000000f0cb1')$$, 'P0001', 'FOCUS_NOT_RUNNING', 'cannot join your own session');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.start_focus('00000000-0000-0000-0000-0000000f0ca3', 25, null, false)$$, 'start again');
select is((select count(*)::int from public.focus_sessions where user_id = '00000000-0000-0000-0000-00000000000a' and ended_at is null), 1, 'a new session closes the earlier one');
select lives_ok($$select public.end_focus('00000000-0000-0000-0000-0000000f0ca3')$$, 'end my session');
select throws_ok($$select public.focus_week_together()$$, 'P0001', 'PRO_REQUIRED', 'weekly total needs Pro');

-- ===== Draw together (nobody asleep, so pushes are deterministic)
select tests.as_admin();
update public.profiles set sleep_start = '00:00', sleep_end = '00:00' where id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('draw1', public.start_live_draw(true)::text);
select ok((select first_live_draw_used from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), 'first live drawing is free and is used up');
select ok(private.live_draw_open(tests.v('couple1')::uuid), 'room is open');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(public.start_live_draw(true)::text, tests.v('draw1'), 'partner joins the open room for free');
select ok(not (select first_live_draw_used from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), 'joining does not use the partner''s free one');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'draw'), 1, 'opening a room invites the partner');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000a' and kind = 'draw'), 0, 'joining a room sends no push');
update public.draw_sessions set started_at = now() - interval '3 hours';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.start_live_draw(false)$$, 'P0001', 'PRO_REQUIRED', 'a second room needs Pro');
select tests.as_anon();
select throws_ok($$select public.send_song(gen_random_uuid(), 'spotify', 'https://open.spotify.com/track/x', 'x', null, null, null)$$, '42501', null, 'anon denied');

select * from finish();
rollback;
