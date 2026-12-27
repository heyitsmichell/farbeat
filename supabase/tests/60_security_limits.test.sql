-- Migration 20261227000068_security_limits.sql (review 2026-12-27, contract part 2).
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
create function tests.uid(c text) returns uuid language sql as $f$ select ('00000000-0000-0000-0060-0000000000' || lpad(c, 2, '0'))::uuid $f$;
create function tests.id(n int) returns uuid language sql as $f$ select ('60000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $f$;
create function tests.pair(p_a text, p_b text) returns uuid language plpgsql as $f$
declare v_code text; v_couple uuid;
begin
  perform tests.as_user(tests.uid(p_a));
  select invite_code into v_code from public.create_invite();
  perform tests.as_user(tests.uid(p_b));
  v_couple := public.join_couple_by_code(v_code);
  perform tests.as_admin();
  return v_couple;
end $f$;
create function tests.pro(p_u text) returns void language sql as $f$
  insert into public.user_entitlements (user_id, is_active, expires_at) values (tests.uid(p_u), true, now() + interval '30 days')
    on conflict (user_id) do update set is_active = true, expires_at = excluded.expires_at;
  select private.recompute_couple_premium((select couple_id from public.couple_members where user_id = tests.uid(p_u) and left_at is null)) $f$;
-- a drawing of s strokes with n points each
create function tests.drawing(s int, n int) returns jsonb language sql as $f$
  select jsonb_build_object('strokes', coalesce((select jsonb_agg(jsonb_build_object('color', 'rose', 'width', 4,
    'points', coalesce((select jsonb_agg(jsonb_build_array(0.5, 0.5)) from generate_series(1, n)), '[]'::jsonb)))
    from generate_series(1, s)), '[]'::jsonb)) $f$;
grant execute on all functions in schema tests to public;

select plan(120);

insert into auth.users (id, email) select tests.uid(n::text), 'u' || n || '@s60.test' from generate_series(1, 30) n;
update public.profiles set display_name = 'user_' || right(id::text, 2), sleep_start = '00:00', sleep_end = '00:00', timezone = 'UTC'
 where id::text like '00000000-0000-0000-0060-%';

-- ---------------------------------------------------------------- 2.1 drawing
select ok(private.valid_game_drawing(tests.drawing(1, 1)), 'one stroke of 1 point');
select ok(private.valid_game_drawing(tests.drawing(1, 500)), 'one stroke of 500 points');
select ok(private.valid_game_drawing(tests.drawing(200, 2)), '200 strokes');
select ok(not private.valid_game_drawing(tests.drawing(1, 501)), '501 points are refused');
select ok(not private.valid_game_drawing(tests.drawing(201, 1)), '201 strokes are refused');
select ok(not private.valid_game_drawing(tests.drawing(1, 0)), 'an empty stroke is refused');
select ok(not private.valid_game_drawing(tests.drawing(0, 0)), 'nothing drawn is refused');
select ok(private.valid_game_drawing('{"strokes":[],"fills":[{"x":0.5,"y":0.5,"color":"rose"}]}'), 'only fills');
select ok(private.valid_game_drawing('{"strokes":[{"color":"rose","width":4,"points":[[0.1,0.2,7],[0.3,0.4]]}]}'), 'a third number is still dropped');
select ok(not private.valid_game_drawing('{"strokes":[{"color":"rose","width":4,"points":[[0.1,0.2,"x"]]}]}'), 'but it must be a number');
select ok(not private.valid_game_drawing('{"strokes":[{"color":"rose","width":4,"points":[[0.1,2]]}]}'), 'out of range is refused');
select ok(not private.valid_game_drawing('{"strokes":[5]}'), 'a stroke that is no object is refused');

-- ---------------------------------------------------------------- 2.2 pushes
select tests.setv('c12', tests.pair('1', '2')::text);
create function tests.draws() returns int language sql as $f$
  select count(*)::int from public.notification_outbox where recipient_id = tests.uid('2') and kind = 'draw' $f$;
select tests.as_user(tests.uid('1'));
select public.start_live_draw(true);
select public.start_live_draw(true);
select tests.as_admin();
select is(tests.draws(), 1, 'a second draw invite inside 5 minutes sends nothing');
update public.notification_outbox set created_at = now() - interval '6 minutes' where recipient_id = tests.uid('2') and kind = 'draw';
select tests.as_user(tests.uid('1'));
select public.start_live_draw(true);
select tests.as_admin();
select is(tests.draws(), 2, 'after 5 minutes it sends again');

select tests.pro('1');
insert into public.morning_voices (id, couple_id, sender_id, recipient_id, storage_path, duration_ms, deliver_after, released_at)
select tests.id(100 + n), tests.v('c12')::uuid, tests.uid('1'), tests.uid('2'), 'x/' || n || '.m4a', 1000, now(), now()
  from generate_series(1, 29) n;
create function tests.voice(n int) returns uuid language sql as $f$
  select public.queue_morning_voice(tests.id(n), tests.v('c12') || '/' || tests.uid('1') || '/' || n || '.m4a', 1000) $f$;
select tests.as_user(tests.uid('1'));
select lives_ok('select tests.voice(130)', 'the 30th voice in 24 hours is fine');
select throws_ok('select tests.voice(131)', 'P0001', 'RATE_LIMITED', 'the 31st is not');
select is(tests.voice(130), tests.id(130), 'a replay at the limit is still answered');
select tests.as_admin();
update public.morning_voices set created_at = now() - interval '25 hours' where id = tests.id(101);
select tests.as_user(tests.uid('1'));
select lives_ok('select tests.voice(131)', 'a day later there is room again');
select tests.as_admin();

-- ---------------------------------------------------------------- 2.3 invite preview
select tests.as_user(tests.uid('3'));
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_admin();
insert into private.blocks (blocker_id, blocked_id, couple_id) values (tests.uid('3'), tests.uid('4'), gen_random_uuid());
create function tests.fails(p_u text) returns int language sql security definer as $f$
  select count(*)::int from private.invite_attempts where user_id = tests.uid(p_u) $f$;
select tests.as_user(tests.uid('4'));
select is_empty($$select * from public.peek_invite('NOSUCH99')$$, 'unknown code: no rows');
select is(tests.fails('4'), 1, 'and one failed attempt');
select is_empty($$select * from public.peek_invite(tests.v('code'))$$, 'blocked, valid code: the same answer');
select is(tests.fails('4'), 2, 'and counted the same');
select tests.as_user(tests.uid('5'));
select results_eq($$select inviter_name from public.peek_invite(tests.v('code'))$$, $$values ('user_03'::text)$$, 'someone else sees the name');
select is(tests.fails('5'), 0, 'with no failed attempt');
select tests.as_admin();
update public.couples set invite_expires_at = now() - interval '1 minute' where invite_code = tests.v('code');
select tests.as_user(tests.uid('4'));
select is_empty($$select * from public.peek_invite(tests.v('code'))$$, 'blocked, expired code: still no rows');
select is(tests.fails('4'), 3, 'and counted');
select tests.as_user(tests.uid('5'));
select ok((select expires_at < now() from public.peek_invite(tests.v('code'))), 'someone else is told it expired');
select tests.as_user(tests.uid('4'));
select public.peek_invite('NOSUCH99'), public.peek_invite('NOSUCH99');
select throws_ok($$select * from public.peek_invite(tests.v('code'))$$, 'P0001', 'RATE_LIMITED', 'the attempts add up to the limit');
select tests.as_admin();

-- ---------------------------------------------------------------- 2.4 time zone, songs
select tests.pair('6', '7');
-- a zone where it is just past midnight now, so anything from the last hours is "yesterday"
select tests.setv('zone', (select case when h = 0 then 'UTC' when h <= 12 then 'Etc/GMT+' || h else 'Etc/GMT-' || (24 - h) end
  from (select extract(hour from now() at time zone 'UTC')::int h) x));
create function tests.song(n int) returns uuid language sql as $f$
  select public.send_song(tests.id(n), 'youtube', 'https://youtu.be/dQw4w9WgXcQ', 'Song', null, null, null) $f$;
create function tests.oldsong(n int, p_u text, p_ago interval) returns void language sql as $f$
  insert into public.songs (id, couple_id, sender_id, recipient_id, provider, url, title, created_at)
  select tests.id(n), m.couple_id, m.user_id, o.user_id, 'youtube', 'https://youtu.be/dQw4w9WgXcQ', 'Old', now() - p_ago
    from public.couple_members m join public.couple_members o on o.couple_id = m.couple_id and o.user_id <> m.user_id
   where m.user_id = tests.uid(p_u) and m.left_at is null $f$;
update public.profiles set timezone = tests.v('zone') where id in (tests.uid('6'), tests.uid('7'));
select tests.oldsong(200, '6', interval '10 hours');
select tests.as_user(tests.uid('6'));
select lives_ok('select tests.song(201)', 'late one evening, early the next morning: not stopped');
select tests.as_user(tests.uid('7'));
select tests.as_admin();
select tests.oldsong(202, '7', interval '10 hours');
select tests.oldsong(203, '7', interval '9 hours');
select tests.as_user(tests.uid('7'));
select throws_ok('select tests.song(204)', 'P0001', 'PRO_REQUIRED', 'a third song in 24 hours is refused though the day is new');
select tests.as_admin();
select tests.pro('7');
select tests.as_user(tests.uid('7'));
select lives_ok('select tests.song(204)', 'Pro is not limited');
select tests.as_admin();

-- ---------------------------------------------------------------- 2.4 and 2.5 videos
update public.app_config set video_enabled = true;
select tests.pair('8', '9');
select tests.pair('10', '11');
select tests.pair('12', '13');
create function tests.path(p_u text, n int) returns text language sql security definer as $f$
  select (select couple_id::text from public.couple_members where user_id = tests.uid(p_u) and left_at is null) || '/' || tests.uid(p_u) || '/' || tests.id(n) || '.mp4' $f$;
insert into storage.objects (bucket_id, name)
select 'videos', tests.path(u, n) from unnest(array['8', '9', '10', '11', '12', '13']) u, generate_series(300, 320) n;
create function tests.video(p_u text, n int, p_reply int default null) returns uuid language sql as $f$
  select public.send_video(tests.id(n), tests.path(p_u, n), 5000, null, case when p_reply is not null then tests.id(p_reply) end, true) $f$;
create function tests.can() returns boolean language sql as $f$ select (public.get_video_state() ->> 'can_send')::boolean $f$;
create function tests.isreply(n int) returns boolean language sql security definer as $f$ select is_reply from public.videos where id = tests.id(n) $f$;

select tests.as_user(tests.uid('8'));
select ok(tests.can(), 'can send at first');
select lives_ok($$select tests.video('8', 300)$$, 'and does');
select ok(not tests.can(), 'then not');
select tests.as_user(tests.uid('9'));
select public.mark_video_watched(tests.id(300));
select tests.as_user(tests.uid('8'));
select public.delete_video(tests.id(300), false);
select ok(not tests.can(), 'a watched video still counts after it is deleted');
select throws_ok($$select tests.video('8', 301)$$, 'P0001', 'VIDEO_LIMIT', 'and sending agrees');

select tests.as_user(tests.uid('9'));
select lives_ok($$select tests.video('9', 302)$$, 'B sends today''s video');
select tests.as_user(tests.uid('8'));
select tests.as_user(tests.uid('8'));
select lives_ok($$select tests.video('8', 303, 302)$$, 'a free reply though today''s video is used');
select ok(tests.isreply(303), 'stored as a reply');
select lives_ok($$select tests.video('8', 304, 302)$$, 'a second free reply');
select lives_ok($$select tests.video('8', 305, 302)$$, 'a third');
select throws_ok($$select tests.video('8', 306, 302)$$, 'P0001', 'VIDEO_LIMIT', 'the 4th reply is a normal video');
select public.delete_video(tests.id(303), true);
select lives_ok($$select tests.video('8', 306, 302)$$, 'a reply taken back unwatched gives a free one back');
select public.delete_video(tests.id(304), true);
select tests.as_user(tests.uid('9'));
select public.delete_video(tests.id(302), true);
select tests.as_user(tests.uid('8'));
select throws_ok($$select tests.video('8', 307, 302)$$, 'P0001', 'VIDEO_LIMIT', 'a reply to a video that is gone is not free');

select tests.as_user(tests.uid('11'));
select lives_ok($$select tests.video('11', 310)$$, 'the other couple: one video arrives');
select tests.as_user(tests.uid('10'));
select lives_ok($$select tests.video('10', 311, 310)$$, 'free reply');
select ok(tests.can(), 'today''s normal video is still there');
select lives_ok($$select tests.video('10', 312, 310)$$, 'second free reply');
select lives_ok($$select tests.video('10', 313, 310)$$, 'third free reply');
select ok(tests.can(), 'today''s normal video is still there after three');
select lives_ok($$select tests.video('10', 314, 310)$$, 'a 4th reply uses it');
select ok(not tests.isreply(314), 'and is stored as a normal video');
select ok(not tests.can(), 'can_send agrees');
select throws_ok($$select tests.video('10', 315)$$, 'P0001', 'VIDEO_LIMIT', 'as does sending');

-- time zone change
select tests.as_admin();
update public.profiles set timezone = tests.v('zone') where id in (tests.uid('12'), tests.uid('13'));
create function tests.oldvideo(n int, p_u text, p_ago interval) returns void language sql as $f$
  insert into public.videos (id, couple_id, sender_id, recipient_id, storage_path, duration_ms, created_at)
  select tests.id(n), m.couple_id, m.user_id, o.user_id, 'old/' || n, 5000, now() - p_ago
    from public.couple_members m join public.couple_members o on o.couple_id = m.couple_id and o.user_id <> m.user_id
   where m.user_id = tests.uid(p_u) and m.left_at is null $f$;
select tests.oldvideo(320, '12', interval '10 hours');
select tests.as_user(tests.uid('12'));
select ok(tests.can(), 'late one evening, early the next morning: can send');
select lives_ok($$select tests.video('12', 301)$$, 'and does');
select tests.as_admin();
select tests.oldvideo(321, '13', interval '10 hours');
select tests.oldvideo(322, '13', interval '9 hours');
select tests.as_user(tests.uid('13'));
select ok(not tests.can(), 'two in 24 hours: cannot, though the day is new');
select throws_ok($$select tests.video('13', 319)$$, 'P0001', 'VIDEO_LIMIT', 'and sending agrees');
select tests.as_admin();

-- ---------------------------------------------------------------- 2.6 Live Activity token
create function tests.tokens(p_t text) returns text language sql security definer as $f$
  select coalesce(string_agg(token, ',' order by token), '') from public.push_tokens where live_activity_push_to_start_token = p_t $f$;
insert into public.push_tokens (user_id, token, platform, created_at) values
  (tests.uid('14'), 'ios-old-device', 'ios', now() - interval '3 days'),
  (tests.uid('14'), 'ios-new-device', 'ios', now() - interval '2 days'),
  (tests.uid('14'), 'android-newest', 'android', now() - interval '1 day'),
  (tests.uid('15'), 'ios-other-person', 'ios', now());
select tests.as_user(tests.uid('14'));
select is(public.set_live_activity_token(repeat('ab', 40), 'ios-old-device'), true, 'set on the named device');
select is(tests.tokens(repeat('ab', 40)), 'ios-old-device', 'on that one only');
select is(public.set_live_activity_token(repeat('ab', 40)), true, 'the old call still works');
select is(tests.tokens(repeat('ab', 40)), 'ios-new-device', 'it takes the newest iPhone row and moves the token');
select tests.as_user(tests.uid('15'));
select is(public.set_live_activity_token(repeat('ab', 40), 'ios-other-person'), true, 'the phone signs in to another account');
select is(tests.tokens(repeat('ab', 40)), 'ios-other-person', 'the token leaves the first account');
select is(public.set_live_activity_token(repeat('cd', 40), 'ios-old-device'), false, 'another account''s push token is not the caller''s row');
select is(tests.tokens(repeat('cd', 40)), '', 'nothing stored');
select tests.as_admin();
set local role anon;
select throws_ok($$select public.set_live_activity_token(repeat('ab', 40), null)$$, '42501', null, 'anon is denied');
reset role;
select is((select count(*)::int from pg_proc where proname = 'set_live_activity_token'), 1, 'only one signature');

-- ---------------------------------------------------------------- 2.7 listening
select tests.setv('c1617', tests.pair('16', '17')::text);
insert into public.listen_sessions (id, couple_id, started_by, started_at, ended_at) values
  (tests.id(400), tests.v('c1617')::uuid, tests.uid('16'), now() - interval '3 days 1 hour', now() - interval '3 days'),
  (tests.id(401), tests.v('c1617')::uuid, tests.uid('16'), now() - interval '26 hours', now() - interval '25 hours'),
  (tests.id(402), tests.v('c1617')::uuid, tests.uid('16'), now() - interval '4 days', null);
select tests.as_user(tests.uid('16'));
select throws_ok($$select public.end_listen(tests.id(400))$$, 'P0001', 'PRO_REQUIRED', 'Free: a session over 2 days old is history');
select lives_ok($$select public.end_listen(tests.id(401))$$, 'Free: yesterday''s summary is still given');
select throws_ok($$select public.end_listen(tests.id(402))$$, 'P0001', 'PRO_REQUIRED', 'Free: also for a room left open days ago');
select tests.as_admin();
select tests.pro('16');
select tests.as_user(tests.uid('16'));
select is(public.end_listen(tests.id(400)) ->> 'session_id', tests.id(400)::text, 'Pro gets it');
select is(public.end_listen(tests.id(402)) ->> 'session_id', tests.id(402)::text, 'and the open one');
select tests.as_admin();

-- ---------------------------------------------------------------- 2.8 gifts
select tests.setv('c1819', tests.pair('18', '19')::text);
create function tests.premium(p_c text) returns boolean language sql as $f$ select private.is_couple_premium(tests.v(p_c)::uuid) $f$;
create function tests.gift(p_t text) returns public.pro_gifts language sql as $f$ select * from public.pro_gifts where transaction_id = p_t $f$;
select tests.setv('g1', public.svc_apply_gift(tests.uid('18'), 'tx-1', now() - interval '1 day')::text);
select ok(tests.premium('c1819'), 'an opened gift makes the couple Pro');
select is(public.svc_revoke_gift(tests.uid('19'), 'tx-1', now() - interval '1 day'), false, 'somebody else''s gift is not revoked');
select ok(tests.premium('c1819') and (tests.gift('tx-1')).revoked_at is null, 'and nothing changed');
select is(public.svc_revoke_gift(tests.uid('18'), 'tx-1', now() - interval '1 day'), true, 'the buyer''s gift is');
select ok(not tests.premium('c1819'), 'Pro ends');
select ok((tests.gift('tx-1')).until = now(), 'it ends now');
update public.pro_gifts set revoked_at = now() - interval '1 hour' where transaction_id = 'tx-1';
select is(public.svc_revoke_gift(tests.uid('18'), 'tx-1', now() - interval '1 day'), true, 'revoking again answers true');
select ok((tests.gift('tx-1')).revoked_at = now() - interval '1 hour', 'and changes nothing');
select is(public.svc_apply_gift(tests.uid('18'), 'tx-1', now() - interval '1 day')::text, tests.v('g1'), 'applying it again finds the same gift');
select ok(not tests.premium('c1819'), 'and does not bring it back');

insert into public.pro_gifts (from_user, opens_at) values (tests.uid('18'), now() + interval '10 days');
select public.svc_apply_gift(tests.uid('18'), 'tx-2', now() - interval '2 hours');
select is(public.svc_revoke_gift(tests.uid('18'), 'store-id', now() - interval '2 hours' + interval '1 second'), true,
          'found by the time of purchase when the id differs');
select ok((tests.gift('tx-2')).until = (tests.gift('tx-2')).opens_at and (tests.gift('tx-2')).revoked_at is not null,
          'an unopened gift ends when it would open');
select is(public.svc_revoke_gift(tests.uid('18'), 'none', now() - interval '5 days'), false, 'nothing found');
update public.pro_gifts set opens_at = now() - interval '1 minute', until = now() - interval '1 minute' where transaction_id = 'tx-2';
select private.recompute_couple_premium(tests.v('c1819')::uuid);
select ok(not tests.premium('c1819'), 'still nothing after its opening day');

select tests.setv('c2021', tests.pair('20', '21')::text);
select public.svc_apply_gift(tests.uid('20'), 'tx-3', now() - interval '1 day');
select private.unpair_user(tests.uid('20'));
select tests.setv('c2122', tests.pair('21', '22')::text);
update public.couples set is_premium = false, pro_source = null, subscribed_by_user_id = null, subscription_expires_at = null
 where id = tests.v('c2122')::uuid;
select private.process_pro_gifts();
select ok(tests.premium('c2122'), 'the job finds a gift by who received it, also in a new couple');
select private.process_pro_gifts();
select ok(tests.premium('c2122'), 'and keeps it');

-- what the buyer and the receiver are told
create function tests.status(p_k text) returns text language sql as $f$ select public.get_pro_status() ->> p_k $f$;
select tests.pair('29', '30');
insert into public.pro_gifts (from_user, opens_at) values (tests.uid('29'), now() + interval '10 days');
select public.svc_apply_gift(tests.uid('29'), 'tx-4', now() - interval '3 hours');
select tests.as_user(tests.uid('29'));
select is((tests.status('gift')::jsonb) ->> 'opened', 'false', 'a normal scheduled gift is shown to its buyer');
select tests.as_admin();
select public.svc_revoke_gift(tests.uid('29'), 'tx-4', now() - interval '3 hours');
select tests.as_user(tests.uid('29'));
select is(tests.status('gift'), null, 'a revoked unopened gift is not shown as scheduled');
select tests.as_admin();
update public.pro_gifts set opens_at = now() - interval '1 minute', until = now() - interval '1 minute' where transaction_id = 'tx-4';
select tests.as_user(tests.uid('30'));
select is(tests.status('last_expired_at'), null, 'and after its opening day the receiver is not told Pro ran out');
select tests.as_admin();

-- ---------------------------------------------------------------- 2.9 exports
select tests.as_user(tests.uid('23'));
select tests.as_admin();
create function tests.request() returns uuid language sql as $f$ select (public.request_data_export()).id $f$;
select tests.as_user(tests.uid('23'));
do $$ begin
  for i in 1..5 loop perform public.cancel_data_export(tests.request()); end loop;
end $$;
select throws_ok('select tests.request()', 'P0001', 'EXPORT_RATE_LIMITED', 'cancelling does not give the request back: 5 a day');
select tests.as_user(tests.uid('24'));
select tests.setv('e1', tests.request()::text);
select tests.as_admin();
set local role service_role;
select is(public.svc_claim_data_export(tests.v('e1')::uuid), true, 'the first worker claims it');
select is(public.svc_claim_data_export(tests.v('e1')::uuid), false, 'a second one does not');
reset role;
update public.data_exports set started_at = now() - interval '11 minutes' where id = tests.v('e1')::uuid;
set local role service_role;
select is(public.svc_claim_data_export(tests.v('e1')::uuid), true, 'after 10 minutes it can be taken over');
select is(public.svc_finish_data_export(tests.v('e1')::uuid, 'x/y.json', now(), now() + interval '7 days'), true, 'finished');
select is(public.svc_finish_data_export(tests.v('e1')::uuid, 'x/z.json', now(), now()), false, 'only once');
select is(public.svc_claim_data_export(tests.v('e1')::uuid), false, 'a ready one cannot be claimed');
reset role;
select is((select status || ' ' || path from public.data_exports where id = tests.v('e1')::uuid), 'ready x/y.json', 'the first result stays');
select tests.as_user(tests.uid('25'));
select tests.setv('e2', tests.request()::text);
select public.cancel_data_export(tests.v('e2')::uuid);
select tests.as_admin();
select is(public.svc_finish_data_export(tests.v('e2')::uuid, 'x/y.json', now(), now()), false, 'a cancelled one is not finished');

-- ---------------------------------------------------------------- 2.10 fund
select tests.pair('26', '27');
select tests.as_user(tests.uid('26'));
select public.set_fund(tests.id(500), 'Flights', 1000000, 'SGD', true);
select tests.as_admin();
create function tests.cycle(n int) returns void language plpgsql as $f$
begin
  perform public.fund_add(tests.id(n), 1, null);
  perform public.fund_undo(tests.id(n));
end $f$;
-- the one who hides the amounts
select tests.as_user(tests.uid('26'));
select lives_ok($$select tests.cycle(n) from generate_series(501, 507) n$$, 'the person hiding the amounts can undo freely');
select tests.as_user(tests.uid('27'));
select lives_ok($$select tests.cycle(n) from generate_series(511, 515) n$$, 'the other person: 5 undos');
select public.fund_add(tests.id(516), 1, null);
select throws_ok($$select public.fund_undo(tests.id(516))$$, 'P0001', 'RATE_LIMITED', 'the 6th is refused');
select tests.as_admin();
update private.fund_undos set created_at = now() - interval '3 days' where user_id = tests.uid('27');
select tests.as_user(tests.uid('27'));
select lives_ok($$select public.fund_undo(tests.id(516))$$, 'allowed again later');
select tests.as_admin();
select is((select count(*)::int from private.fund_undos where user_id = tests.uid('27')), 1, 'old rows are removed');
select tests.as_user(tests.uid('26'));
select public.set_fund(tests.id(500), null, null, null, false);
select tests.as_user(tests.uid('27'));
select lives_ok($$select tests.cycle(n) from generate_series(521, 527) n$$, 'no limit when amounts are shown');
select tests.as_admin();

-- ---------------------------------------------------------------- 2.11 weather
select public.svc_upsert_weather(tests.uid('28'), 'rain', 10);
select is((select count(*)::int from public.user_weather where user_id = tests.uid('28')), 0, 'weather off: nothing stored');
update public.profiles set weather_lat = 1.3, weather_lon = 103.8 where id = tests.uid('28');
select public.svc_upsert_weather(tests.uid('28'), 'rain', 10);
select is((select condition from public.user_weather where user_id = tests.uid('28')), 'rain', 'weather on: stored');

-- ---------------------------------------------------------------- service functions
select ok(not has_function_privilege(r, f, 'execute'), r || ' cannot call ' || f)
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['public.svc_revoke_gift(uuid,text,timestamptz)', 'public.svc_claim_data_export(uuid)',
                    'public.svc_finish_data_export(uuid,text,timestamptz,timestamptz)', 'public.svc_apply_gift(uuid,text,timestamptz)',
                    'public.svc_upsert_weather(uuid,text,numeric)']) f;
select ok(has_function_privilege('service_role', 'public.svc_revoke_gift(uuid,text,timestamptz)', 'execute')
      and has_function_privilege('service_role', 'public.svc_claim_data_export(uuid)', 'execute')
      and has_function_privilege('service_role', 'public.svc_finish_data_export(uuid,text,timestamptz,timestamptz)', 'execute'),
      'service_role can');

select * from finish();
rollback;
