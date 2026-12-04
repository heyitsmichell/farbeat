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
select plan(75);

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c']) c;
select tests.as_admin();
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
-- everyone awake by default (sleep window disabled)
update public.profiles set sleep_start = '00:00', sleep_end = '00:00';

-- ===== flags: defaults, owner-only update, partner can read
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select share_felt_receipts and share_presence from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), true, 'flags default to true');
select is((select share_presence from public.profiles where id = '00000000-0000-0000-0000-00000000000a'), true, 'partner can read share_presence');
select is(tests.rows_affected($$update public.profiles set share_presence = false where id = '00000000-0000-0000-0000-00000000000a'$$), 0, 'cannot update partner flags');
select lives_ok($$update public.profiles set share_presence = false where id = '00000000-0000-0000-0000-00000000000b'$$, 'owner updates own presence flag');
select is((select share_presence from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), false, 'presence flag stored');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((select share_presence from public.profiles where id = '00000000-0000-0000-0000-00000000000b'), false, 'partner sees presence flag off');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$update public.profiles set share_presence = true where id = '00000000-0000-0000-0000-00000000000b'$$, 'presence flag restored');

-- ===== felt receipts: taps
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.send_tap('b0000000-0000-0000-0000-000000000001'), 1, 'A taps');
select throws_ok($$select public.ack_felt('tap', 'b0000000-0000-0000-0000-000000000001')$$, 'P0001', 'NOT_RECIPIENT', 'sender cannot ack own tap');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$select public.ack_felt('tap', 'b0000000-0000-0000-0000-000000000001')$$, 'P0001', 'NOT_PAIRED', 'outsider cannot ack');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.ack_felt('vibe', 'b0000000-0000-0000-0000-000000000001')$$, 'P0001', 'INVALID_KIND', 'unknown kind rejected');
select throws_ok($$select public.ack_felt('tap', gen_random_uuid())$$, 'P0001', 'NOT_RECIPIENT', 'unknown id rejected');
select is(public.ack_felt('tap', 'b0000000-0000-0000-0000-000000000001'), true, 'recipient acks tap');
select is(public.ack_felt('tap', 'b0000000-0000-0000-0000-000000000001'), false, 'ack is idempotent');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((select felt_at is not null from public.taps where id = 'b0000000-0000-0000-0000-000000000001'), true, 'sender sees felt_at');
select throws_ok($$update public.taps set felt_at = null$$, '42501', null, 'client cannot write felt_at');

-- ===== felt receipts: heartbeats + setting
select public.send_heartbeat('c0000000-0000-0000-0000-000000000001', '[{"t_ms":0,"dur_ms":100,"intensity":0.5}]'::jsonb);
select public.send_heartbeat('c0000000-0000-0000-0000-000000000002', '[{"t_ms":0,"dur_ms":100,"intensity":0.5}]'::jsonb);
select throws_ok($$select public.ack_felt('heartbeat', 'c0000000-0000-0000-0000-000000000001')$$, 'P0001', 'NOT_RECIPIENT', 'sender cannot ack own heartbeat');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(public.ack_felt('heartbeat', 'c0000000-0000-0000-0000-000000000001'), true, 'recipient acks heartbeat');
select is(public.ack_felt('heartbeat', 'c0000000-0000-0000-0000-000000000001'), false, 'heartbeat ack idempotent');
select lives_ok($$update public.profiles set share_felt_receipts = false where id = '00000000-0000-0000-0000-00000000000b'$$, 'B disables felt receipts');
select is(public.ack_felt('heartbeat', 'c0000000-0000-0000-0000-000000000002'), false, 'disabled: ack is a no-op returning false');
select tests.as_admin();
select is((select felt_at is null from public.heartbeats where id = 'c0000000-0000-0000-0000-000000000002'), true, 'disabled: nothing recorded');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$update public.profiles set share_felt_receipts = true where id = '00000000-0000-0000-0000-00000000000b'$$, 'B re-enables felt receipts');
select is(public.ack_felt('heartbeat', 'c0000000-0000-0000-0000-000000000002'), true, 're-enabled: ack records');

-- ===== hug kind
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.send_hug('d0000000-0000-0000-0000-000000000001')$$, 'A sends a hug');
select lives_ok($$select public.send_hug('d0000000-0000-0000-0000-000000000001')$$, 'hug replay is a no-op');
select is(public.send_tap('b0000000-0000-0000-0000-000000000002'), 2, 'hugs do not count toward the tap counter');
select throws_ok($$insert into public.taps (id, couple_id, sender_id, kind) values (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'hug')$$, '42501', null, 'no direct hug inserts');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.taps where kind = 'hug'), 1, 'partner sees the hug');
select is(public.ack_felt('tap', 'd0000000-0000-0000-0000-000000000001'), true, 'hug can be acked as felt');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'hug' and not silent), 1, 'one alert for the hug (replay did not duplicate)');
select throws_ok($$insert into public.taps (id, couple_id, sender_id, kind) values (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'kiss')$$, '23514', null, 'tap kind set enforced');
update public.profiles set sleep_start = '00:00', sleep_end = '23:59' where id = '00000000-0000-0000-0000-00000000000b';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.send_hug('d0000000-0000-0000-0000-000000000002');
select tests.as_admin();
update public.profiles set sleep_start = '00:00', sleep_end = '00:00';
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'hug' and not silent), 1, 'hug during sleep window raises no alert');

-- ===== prompt reactions
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('cp', (select couple_prompt_id::text from public.ensure_today_prompt()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.prompt_responses (couple_prompt_id, couple_id, user_id, body)
  values (tests.v('cp')::uuid, tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'B answer');
select tests.as_admin();
select tests.setv('ans_b', (select id::text from public.prompt_responses where user_id = '00000000-0000-0000-0000-00000000000b' and couple_prompt_id = tests.v('cp')::uuid));
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.react_to_answer(tests.v('ans_b')::uuid, 'heart')$$, 'P0001', 'NOT_REVEALED', 'reaction blocked before reveal');
insert into public.prompt_responses (couple_prompt_id, couple_id, user_id, body)
  values (tests.v('cp')::uuid, tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'A answer');
select tests.as_admin();
select tests.setv('ans_a', (select id::text from public.prompt_responses where user_id = '00000000-0000-0000-0000-00000000000a' and couple_prompt_id = tests.v('cp')::uuid));
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.react_to_answer(tests.v('ans_b')::uuid, 'heart')$$, 'reaction allowed after reveal');
select throws_ok($$select public.react_to_answer(tests.v('ans_a')::uuid, 'heart')$$, 'P0001', 'CANNOT_REACT_OWN', 'cannot react to own answer');
select throws_ok($$select public.react_to_answer(tests.v('ans_b')::uuid, 'poop')$$, 'P0001', 'INVALID_REACTION', 'reaction outside the fixed set rejected');
select throws_ok($$select public.react_to_answer(gen_random_uuid(), 'heart')$$, 'P0001', 'ANSWER_NOT_FOUND', 'unknown answer rejected');
select lives_ok($$select public.react_to_answer(tests.v('ans_b')::uuid, 'fire')$$, 'second reaction upserts');
select is((select count(*)::int from public.prompt_reactions where reactor_id = '00000000-0000-0000-0000-00000000000a'), 1, 'one reaction per reactor per answer');
select is((select reaction from public.prompt_reactions where reactor_id = '00000000-0000-0000-0000-00000000000a'), 'fire', 'upsert replaced the reaction');
select throws_ok($$insert into public.prompt_reactions (couple_id, couple_prompt_id, response_id, reactor_id, reaction) values (tests.v('couple1')::uuid, tests.v('cp')::uuid, tests.v('ans_b')::uuid, '00000000-0000-0000-0000-00000000000a', 'heart')$$, '42501', null, 'no direct reaction inserts');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.react_to_answer(tests.v('ans_a')::uuid, 'laugh')$$, 'B reacts to A answer');
select is((select count(*)::int from public.prompt_reactions), 2, 'partners see both reactions');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.prompt_reactions), 0, 'outsider reads no reactions');
select throws_ok($$select public.react_to_answer(tests.v('ans_a')::uuid, 'heart')$$, 'P0001', 'NOT_PAIRED', 'outsider cannot react');
select tests.as_admin();
select throws_ok($$update public.prompt_reactions set reaction = 'meh'$$, '23514', null, 'CHECK constraint enforces the reaction set');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.clear_answer_reaction(tests.v('ans_b')::uuid)$$, 'clear own reaction');
select lives_ok($$select public.clear_answer_reaction(tests.v('ans_b')::uuid)$$, 'clearing again is a no-op');
select is((select count(*)::int from public.prompt_reactions), 1, 'only the partner reaction remains');
select lives_ok($$select public.clear_answer_reaction(tests.v('ans_a')::uuid)$$, 'clearing a reaction that is not yours deletes nothing');
select is((select count(*)::int from public.prompt_reactions), 1, 'partner reaction untouched');

-- ===== days we touched (anchor timezone Pacific/Auckland = UTC+13 in March)
select tests.as_admin();
update public.couples set anchor_timezone = 'Pacific/Auckland' where id = tests.v('couple1')::uuid;
delete from private.interaction_days where couple_id = tests.v('couple1')::uuid;
insert into public.taps (id, couple_id, sender_id, created_at) values
  (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '2026-03-10 11:30:00+00'),  -- Auckland 03-11
  (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', '2026-03-10 11:45:00+00');  -- same Auckland day
insert into public.heartbeats (id, couple_id, sender_id, pattern, created_at) values
  (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '[{"t_ms":0,"dur_ms":100,"intensity":0.5}]'::jsonb, '2026-03-10 09:00:00+00'); -- Auckland 03-10
insert into public.vibe_checkins (couple_id, user_id, vibe, created_at) values
  (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'missing_you', '2026-03-12 12:00:00+00');      -- 03-13
insert into public.letters (couple_id, author_id, recipient_id, title, unlock_type, created_at) values
  (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'hi', 'feeling', '2026-03-14 06:00:00+00'); -- 03-14
insert into public.hand_holds (couple_id, user_id, started_at, ended_at, created_at) values
  (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '2026-03-15 05:58:00+00', '2026-03-15 06:00:00+00', '2026-03-15 06:00:00+00'); -- 03-15
insert into public.tuck_ins (id, couple_id, sender_id, recipient_id, night_date, created_at) values
  (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', '2026-03-16', '2026-03-16 06:00:00+00'); -- 03-16
insert into public.couple_prompts (id, couple_id, prompt_id, prompt_date)
  select 'e0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, d.id, '2026-03-17'
  from public.daily_prompts d where d.id <> (select prompt_id from public.couple_prompts where id = tests.v('cp')::uuid) limit 1;
insert into public.prompt_responses (couple_prompt_id, couple_id, user_id, body, created_at)
  values ('e0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'old', '2026-03-17 06:00:00+00'); -- 03-17
select is((select count(*)::int from private.interaction_days where couple_id = tests.v('couple1')::uuid), 7, 'ledger: distinct anchor-timezone days across tables (03-10,11,13,14,15,16,17)');
delete from public.letters where couple_id = tests.v('couple1')::uuid;
delete from public.taps where created_at < '2026-03-11';
select is((select count(*)::int from private.interaction_days where couple_id = tests.v('couple1')::uuid), 7, 'ledger: deleting source rows never decreases it');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.send_tap(gen_random_uuid());
select tests.as_admin();
select is((select count(*)::int from private.interaction_days where couple_id = tests.v('couple1')::uuid), 8, 'ledger: a new interaction today adds one day');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.send_tap(gen_random_uuid());
select tests.as_admin();
select is((select count(*)::int from private.interaction_days where couple_id = tests.v('couple1')::uuid), 8, 'ledger: more interactions the same day add nothing');

-- ===== "N days of us" (R15-16): calendar days from together-since, else the pairing day; day 1 = start day (anchor tz)
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.get_together_days(), 1, 'paired today, no together-since date: day 1 (interaction days do not count)');
select tests.as_admin();
update public.couple_members set joined_at = now() - interval '30 days' where couple_id = tests.v('couple1')::uuid and user_id = '00000000-0000-0000-0000-00000000000a';
update public.couple_members set joined_at = now() - interval '4 days' where couple_id = tests.v('couple1')::uuid and user_id = '00000000-0000-0000-0000-00000000000b';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.get_together_days(), 5, 'counts from the day the second member joined, not the invite');
select public.set_together_since((now() at time zone 'Pacific/Auckland')::date - 99);
select is(public.get_together_days(), 100, 'together-since date wins over the pairing day');
select is((public.get_welcome_back()->>'days')::int, 100, 'Welcome back shows the same count');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(public.get_together_days(), 100, 'partner sees the same count');
select public.set_together_since(current_date + 1);
select is(public.get_together_days(), 1, 'a date in the future never shows less than 1');
select public.set_together_since(null);
select is(public.get_together_days(), 5, 'clearing the date falls back to the pairing day');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select count(*) from private.interaction_days$$, '42501', null, 'ledger not readable by clients');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$select public.get_together_days()$$, 'P0001', 'NOT_PAIRED', 'outsider cannot read the counter');

-- ===== unpair: no more acks / reactions
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.unpair_couple();
select throws_ok($$select public.get_together_days()$$, 'P0001', 'NOT_PAIRED', 'archived couple: no counter RPC');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.ack_felt('tap', 'b0000000-0000-0000-0000-000000000002')$$, 'P0001', 'NOT_PAIRED', 'archived couple: no acks');
select throws_ok($$select public.react_to_answer(tests.v('ans_a')::uuid, 'heart')$$, 'P0001', 'NOT_PAIRED', 'archived couple: no reactions');
select is((select count(*)::int from public.prompt_reactions), 1, 'archived couple data still readable in the 30-day window');

-- ===== anon
select tests.as_anon();
select throws_ok($$select count(*) from public.prompt_reactions$$, '42501', null, 'anon blocked from reactions');
select throws_ok($$select public.ack_felt('tap', gen_random_uuid())$$, '42501', null, 'anon cannot ack_felt');
select throws_ok($$select public.react_to_answer(gen_random_uuid(), 'heart')$$, '42501', null, 'anon cannot react');
select throws_ok($$select public.clear_answer_reaction(gen_random_uuid())$$, '42501', null, 'anon cannot clear reaction');
select throws_ok($$select public.send_hug(gen_random_uuid())$$, '42501', null, 'anon cannot hug');
select throws_ok($$select public.get_together_days()$$, '42501', null, 'anon cannot read counter');

select * from finish();
rollback;
