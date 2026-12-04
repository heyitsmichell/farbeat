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
select plan(115);

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c']) c;
select tests.as_admin();
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
update public.profiles set sleep_start = '00:00', sleep_end = '00:00';
-- Couple Pro: this suite tests the features, not the paywall (gates are covered in 09), so couple1 is Pro.
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);

-- ===== touch patterns: save / upsert / partner + outsider
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.save_touch_pattern('a1000000-0000-0000-0000-000000000001', 'Hello', 'sky', '[{"on_ms":100,"off_ms":100},{"on_ms":200,"off_ms":300}]'::jsonb), 'a1000000-0000-0000-0000-000000000001'::uuid, 'save returns the pattern id');
select lives_ok($$select public.save_touch_pattern('a1000000-0000-0000-0000-000000000001', 'Renamed', 'mint', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'second save with same id upserts');
select is((select count(*)::int from public.touch_patterns), 1, 'upsert did not duplicate');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select name || color from public.touch_patterns where id = 'a1000000-0000-0000-0000-000000000001'), 'Renamedmint', 'partner sees the shared pattern, updated');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.touch_patterns), 0, 'outsider reads no patterns');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), 'x', 'sky', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'P0001', 'NOT_PAIRED', 'outsider cannot save');
select throws_ok($$select public.delete_touch_pattern('a1000000-0000-0000-0000-000000000001')$$, 'P0001', 'NOT_PAIRED', 'outsider cannot delete');
select throws_ok($$select public.send_touch(gen_random_uuid(), null)$$, 'P0001', 'NOT_PAIRED', 'outsider cannot send a touch');
select is((select count(*)::int from public.touches), 0, 'outsider reads no touches');

-- ===== pattern validation
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), '', 'sky', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'P0001', 'INVALID_NAME', 'empty name rejected');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), repeat('n', 25), 'sky', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'P0001', 'INVALID_NAME', 'name over 24 chars rejected');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), 'x', 'neon', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'P0001', 'INVALID_COLOR', 'color outside palette rejected');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), 'x', 'sky', '[]'::jsonb)$$, 'P0001', 'INVALID_PATTERN', 'empty pattern rejected');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), 'x', 'sky', (select jsonb_agg(jsonb_build_object('on_ms', 50, 'off_ms', 50)) from generate_series(1, 13)))$$, 'P0001', 'INVALID_PATTERN', '13 pulses rejected');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), 'x', 'sky', '[{"on_ms":29,"off_ms":100}]'::jsonb)$$, 'P0001', 'INVALID_PATTERN', 'on_ms below 30 rejected');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), 'x', 'sky', '[{"on_ms":100,"off_ms":1201}]'::jsonb)$$, 'P0001', 'INVALID_PATTERN', 'off_ms above 1200 rejected');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), 'x', 'sky', (select jsonb_agg(jsonb_build_object('on_ms', 500, 'off_ms', 600)) from generate_series(1, 6)))$$, 'P0001', 'INVALID_PATTERN', 'total over 6000 ms rejected');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), 'x', 'sky', '[{"on_ms":"100","off_ms":100}]'::jsonb)$$, 'P0001', 'INVALID_PATTERN', 'non-numeric pulse rejected');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), 'x', 'sky', '{"on_ms":100,"off_ms":100}'::jsonb)$$, 'P0001', 'INVALID_PATTERN', 'non-array pattern rejected');
select lives_ok($$select public.save_touch_pattern('a1000000-0000-0000-0000-000000000002', 'Edge', 'rose', (select jsonb_agg(jsonb_build_object('on_ms', 600, 'off_ms', 600)) from generate_series(1, 5)))$$, 'exactly 6000 ms total accepted');

-- ===== limit 12, delete
select public.save_touch_pattern(gen_random_uuid(), 'p' || g, 'butter', '[{"on_ms":100,"off_ms":100}]'::jsonb) from generate_series(1, 10) g;
select is((select count(*)::int from public.touch_patterns), 12, 'twelve patterns stored');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), 'one too many', 'sky', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'P0001', 'PATTERN_LIMIT', '13th pattern rejected');
select lives_ok($$select public.save_touch_pattern('a1000000-0000-0000-0000-000000000002', 'Edge2', 'rose', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'editing an existing pattern at the limit still works');
select throws_ok($$insert into public.touch_patterns (id, couple_id, created_by, name, color, pattern) values (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'd', 'sky', '[]')$$, '42501', null, 'no direct pattern inserts');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.delete_touch_pattern('a1000000-0000-0000-0000-000000000001')$$, 'partner deletes a shared pattern');
select is((select count(*)::int from public.touch_patterns), 11, 'pattern gone');
select throws_ok($$select public.delete_touch_pattern('a1000000-0000-0000-0000-000000000001')$$, 'P0001', 'PATTERN_NOT_FOUND', 'deleting again is PATTERN_NOT_FOUND');
select lives_ok($$select public.save_touch_pattern('a1000000-0000-0000-0000-000000000003', 'Goodnight', 'lavender', '[{"on_ms":300,"off_ms":200},{"on_ms":300,"off_ms":200}]'::jsonb)$$, 'B saves a pattern back up to 12');

-- ===== send_touch
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.send_touch('a2000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000003'), 'a2000000-0000-0000-0000-000000000001'::uuid, 'A sends a named touch');
select is(public.send_touch('a2000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000003'), 'a2000000-0000-0000-0000-000000000001'::uuid, 'replay returns the same id');
select is((select count(*)::int from public.touches), 1, 'replay did not duplicate');
select tests.as_admin();
select ok(exists (select 1 from private.interaction_days where couple_id = tests.v('couple1')::uuid), 'a touch lands in the days-together ledger');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select pattern_name || color from public.touches where id = 'a2000000-0000-0000-0000-000000000001'), 'Goodnightlavender', 'partner reads the touch snapshot');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'touch' and not silent and body = 'user_a sent you ' || chr(8220) || 'Goodnight' || chr(8221)), 1, 'one alert with the pattern name');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.send_touch('a2000000-0000-0000-0000-000000000002', null)$$, 'default heart touch is free');
select tests.as_admin();
select is((select count(*)::int from public.touches where pattern_name = 'Heart' and pattern_id is null and sender_id = '00000000-0000-0000-0000-00000000000a'), 1, 'default heart pattern delivered');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.send_touch(gen_random_uuid(), gen_random_uuid())$$, 'P0001', 'PATTERN_NOT_FOUND', 'unknown pattern rejected');
select tests.as_admin();
update public.profiles
   set sleep_start = ((now() at time zone timezone)::time - interval '1 hour'),
       sleep_end   = ((now() at time zone timezone)::time + interval '1 hour')
 where id = '00000000-0000-0000-0000-00000000000b';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.send_touch('a2000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000003');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'touch' and not silent), 2, 'touch during the sleep window raises no new alert (only the two earlier ones)');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'digest'), 1, 'touch during sleep queues a digest');
update public.profiles set sleep_start = '00:00', sleep_end = '00:00';
insert into public.touches (id, couple_id, sender_id, pattern_name, color, pattern)
  select gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'Heart', 'blush', '[{"on_ms":100,"off_ms":100}]'::jsonb from generate_series(1, 100);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.send_touch(gen_random_uuid(), null)$$, 'P0001', 'RATE_LIMITED', 'daily touch limit enforced');
select throws_ok($$insert into public.touches (id, couple_id, sender_id, pattern_name, color, pattern) values (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'x', 'sky', '[]')$$, '42501', null, 'no direct touch inserts');

-- ===== cargo: hearts
select tests.as_admin();
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid), 0, 'no cargo before any milestone');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.send_tap(gen_random_uuid()) from generate_series(1, 10);
select tests.as_admin();
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid and milestone_key = 'hearts:10' and reason = 'hearts_10'), 1, 'every 10th heart earns cargo');
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid), 1, 'only one item after 10 hearts');
delete from public.taps where id = (select id from public.taps order by created_at desc, id limit 1);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.send_tap(gen_random_uuid());
select tests.as_admin();
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid), 1, 'replaying the 10th heart does not double-award');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select public.send_tap(gen_random_uuid()) from generate_series(1, 10);
select tests.as_admin();
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid and reason = 'hearts_10'), 2, 'cargo is shared: either partner moves the count');
-- prompt week
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('cp', (select couple_prompt_id::text from public.ensure_today_prompt()));
insert into public.prompt_responses (couple_prompt_id, couple_id, user_id, body)
  values (tests.v('cp')::uuid, tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'A answer');
select tests.as_admin();
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid and reason = 'prompt_week'), 0, 'one answer alone earns nothing');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.prompt_responses (couple_prompt_id, couple_id, user_id, body)
  values (tests.v('cp')::uuid, tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'B answer');
select tests.as_admin();
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid and reason = 'prompt_week'), 1, 'both answered earns cargo');
delete from public.prompt_responses where user_id = '00000000-0000-0000-0000-00000000000b';
insert into public.prompt_responses (couple_prompt_id, couple_id, user_id, body)
  values (tests.v('cp')::uuid, tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'B again');
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid and reason = 'prompt_week'), 1, 'prompt cargo is once per week');
-- hand hold
insert into public.hand_holds (couple_id, user_id, started_at, ended_at)
  values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', now() - interval '2 minutes', now());
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid and reason = 'hold_hands'), 1, 'completed hold earns cargo');
-- letter
insert into public.letters (id, couple_id, author_id, recipient_id, title, unlock_type)
  values ('a3000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'hi', 'feeling');
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid and reason = 'letter_opened'), 0, 'unopened letter earns nothing');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select public.open_letter('a3000000-0000-0000-0000-000000000001');
select public.open_letter('a3000000-0000-0000-0000-000000000001');
select tests.as_admin();
select is((select count(*)::int from public.cargo_items where couple_id = tests.v('couple1')::uuid and reason = 'letter_opened'), 1, 'opened letter earns cargo once');
-- reading
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from public.get_cargo()), 5, 'get_cargo returns all five items');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.cargo_items), 5, 'partner reads the same shelf');
select throws_ok($$insert into public.cargo_items (couple_id, kind, reason, milestone_key) values (tests.v('couple1')::uuid, 'ribbon', 'hearts_10', 'x')$$, '42501', null, 'clients cannot grant cargo');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.cargo_items), 0, 'outsider reads no cargo');
select throws_ok($$select * from public.get_cargo()$$, 'P0001', 'NOT_PAIRED', 'outsider get_cargo is NOT_PAIRED');

-- ===== games: seeds + isolation
select tests.as_admin();
select tests.setv('q', (select id::text from public.game_questions order by body limit 1));
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int >= 30 from public.game_questions), true, 'at least 30 seeded questions');
select throws_ok($$insert into public.game_questions (body, options) values ('x', array['a','b'])$$, '42501', null, 'clients cannot write the catalog');
select lives_ok($$select public.start_guess_round('a4000000-0000-0000-0000-000000000001', tests.v('q')::uuid, null, null, 1)$$, 'A starts a round from the catalog');
select lives_ok($$select public.start_guess_round('a4000000-0000-0000-0000-000000000001', tests.v('q')::uuid, null, null, 1)$$, 'replay is a no-op');
select is((select count(*)::int from public.game_rounds), 1, 'replay did not duplicate');
select throws_ok($$select public.start_guess_round(gen_random_uuid(), null, 'Tea or coffee?', array['tea','coffee'], 0)$$, 'P0001', 'ROUND_OPEN', 'one open round per asker');
select throws_ok($$select public.submit_guess('a4000000-0000-0000-0000-000000000001', 0)$$, 'P0001', 'NOT_YOUR_ROUND', 'asker cannot guess own round');
select is((select asker_choice from public.get_game_rounds() where id = 'a4000000-0000-0000-0000-000000000001'), 1, 'asker sees own choice');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select question is not null and revealed_choice is null from public.game_rounds where id = 'a4000000-0000-0000-0000-000000000001'), true, 'partner sees the question but no revealed choice');
select throws_ok($$select asker_choice from public.game_rounds$$, '42703', null, 'no asker_choice column on the table');
select throws_ok($$select * from private.game_round_secrets$$, '42501', null, 'secrets table unreadable by clients');
select is((select asker_choice from public.get_game_rounds() where id = 'a4000000-0000-0000-0000-000000000001'), null, 'get_game_rounds hides the choice from the partner');
select throws_ok($$select public.submit_guess('a4000000-0000-0000-0000-000000000001', 9)$$, 'P0001', 'INVALID_CHOICE', 'out-of-range guess rejected');
select throws_ok($$select public.submit_guess('a4000000-0000-0000-0000-000000000001', -1)$$, 'P0001', 'INVALID_CHOICE', 'negative guess rejected');
select throws_ok($$select public.submit_guess(gen_random_uuid(), 0)$$, 'P0001', 'ROUND_NOT_FOUND', 'unknown round rejected');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.game_rounds), 0, 'outsider reads no rounds');
select throws_ok($$select public.submit_guess('a4000000-0000-0000-0000-000000000001', 1)$$, 'P0001', 'NOT_PAIRED', 'outsider cannot guess');
select throws_ok($$select public.start_guess_round(gen_random_uuid(), null, 'q', array['a','b'], 0)$$, 'P0001', 'NOT_PAIRED', 'outsider cannot start a round');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(((public.submit_guess('a4000000-0000-0000-0000-000000000001', 1))->>'correct')::boolean, true, 'correct guess is reported');
select throws_ok($$select public.submit_guess('a4000000-0000-0000-0000-000000000001', 1)$$, 'P0001', 'ALREADY_GUESSED', 'guess only once');
select is((select revealed_choice from public.game_rounds where id = 'a4000000-0000-0000-0000-000000000001'), 1, 'choice is revealed after the guess');
select is((select asker_choice from public.get_game_rounds() where id = 'a4000000-0000-0000-0000-000000000001'), 1, 'get_game_rounds reveals after the guess');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.cancel_guess_round('a4000000-0000-0000-0000-000000000001')$$, 'P0001', 'ALREADY_GUESSED', 'a guessed round cannot be cancelled');

-- ===== custom rounds, validation, cancel
select throws_ok($$select public.start_guess_round(gen_random_uuid(), null, repeat('q', 141), array['a','b'], 0)$$, 'P0001', 'INVALID_ROUND', 'custom question over 140 chars rejected');
select throws_ok($$select public.start_guess_round(gen_random_uuid(), null, 'q', array['only one'], 0)$$, 'P0001', 'INVALID_ROUND', 'fewer than 2 options rejected');
select throws_ok($$select public.start_guess_round(gen_random_uuid(), null, 'q', array['a','b','c','d','e'], 0)$$, 'P0001', 'INVALID_ROUND', 'more than 4 options rejected');
select throws_ok($$select public.start_guess_round(gen_random_uuid(), null, 'q', array['a','b'], 2)$$, 'P0001', 'INVALID_CHOICE', 'choice outside the options rejected');
select throws_ok($$select public.start_guess_round(gen_random_uuid(), gen_random_uuid(), null, null, 0)$$, 'P0001', 'QUESTION_NOT_FOUND', 'unknown catalog question rejected');
select lives_ok($$select public.start_guess_round('a4000000-0000-0000-0000-000000000002', null, 'Tea or coffee?', array['tea','coffee'], 0)$$, 'custom round after the previous was guessed');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(((public.submit_guess('a4000000-0000-0000-0000-000000000002', 1))->>'correct')::boolean, false, 'wrong guess reports false');
select is((select count(*)::int from public.game_rounds where correct is false), 1, 'wrong guess is stored without penalty');
select lives_ok($$select public.start_guess_round('a4000000-0000-0000-0000-000000000003', null, 'Sea or mountains?', array['sea','mountains'], 1)$$, 'B starts own round (one open per asker, not per couple)');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.start_guess_round('a4000000-0000-0000-0000-000000000004', null, 'Night owl or early bird?', array['owl','bird'], 0)$$, 'A starts a new round with B open');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.cancel_guess_round('a4000000-0000-0000-0000-000000000004')$$, 'P0001', 'NOT_YOUR_ROUND', 'only the asker can cancel');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.cancel_guess_round('a4000000-0000-0000-0000-000000000004')$$, 'asker cancels an open round');
select throws_ok($$select public.cancel_guess_round('a4000000-0000-0000-0000-000000000004')$$, 'P0001', 'ROUND_NOT_FOUND', 'cancelled round is gone');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.submit_guess('a4000000-0000-0000-0000-000000000004', 0)$$, 'P0001', 'ROUND_NOT_FOUND', 'cannot guess a cancelled round');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$insert into public.game_rounds (id, couple_id, asker_id, question, options) values (gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'q', array['a','b'])$$, '42501', null, 'no direct round inserts');
select throws_ok($$update public.game_rounds set guess_choice = 0$$, '42501', null, 'no direct round updates');

-- ===== unpair: nothing earned is removed; game RPCs need an active couple
select tests.as_admin();
select tests.setv('cargo_before', (select count(*)::text from public.cargo_items));
delete from public.taps;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.unpair_couple();
select tests.as_admin();
select is((select count(*)::text from public.cargo_items), tests.v('cargo_before'), 'cargo survives unpair and source deletions');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.submit_guess('a4000000-0000-0000-0000-000000000003', 1)$$, 'P0001', 'NOT_PAIRED', 'archived couple: no guesses');
select throws_ok($$select * from public.get_cargo()$$, 'P0001', 'NOT_PAIRED', 'archived couple: get_cargo needs an active couple');
select throws_ok($$select public.send_touch(gen_random_uuid(), null)$$, 'P0001', 'NOT_PAIRED', 'archived couple: no touches');
select is((select count(*)::int from public.cargo_items where earned_by = '00000000-0000-0000-0000-00000000000b'), 3, 'after unpair B still reads own cargo (ADR-023)');
select is((select count(*)::int from public.cargo_items where earned_by = '00000000-0000-0000-0000-00000000000a'), 0, 'after unpair B no longer reads A cargo (ADR-023)');

-- ===== anon
select tests.as_anon();
select throws_ok($$select count(*) from public.touch_patterns$$, '42501', null, 'anon blocked from touch_patterns');
select throws_ok($$select count(*) from public.touches$$, '42501', null, 'anon blocked from touches');
select throws_ok($$select count(*) from public.cargo_items$$, '42501', null, 'anon blocked from cargo_items');
select throws_ok($$select count(*) from public.game_questions$$, '42501', null, 'anon blocked from game_questions');
select throws_ok($$select count(*) from public.game_rounds$$, '42501', null, 'anon blocked from game_rounds');
select throws_ok($$select public.save_touch_pattern(gen_random_uuid(), 'x', 'sky', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, '42501', null, 'anon cannot save_touch_pattern');
select throws_ok($$select public.delete_touch_pattern(gen_random_uuid())$$, '42501', null, 'anon cannot delete_touch_pattern');
select throws_ok($$select public.send_touch(gen_random_uuid(), null)$$, '42501', null, 'anon cannot send_touch');
select throws_ok($$select * from public.get_cargo()$$, '42501', null, 'anon cannot get_cargo');
select throws_ok($$select public.start_guess_round(gen_random_uuid(), null, 'q', array['a','b'], 0)$$, '42501', null, 'anon cannot start_guess_round');
select throws_ok($$select public.submit_guess(gen_random_uuid(), 0)$$, '42501', null, 'anon cannot submit_guess');
select throws_ok($$select public.cancel_guess_round(gen_random_uuid())$$, '42501', null, 'anon cannot cancel_guess_round');
select throws_ok($$select * from public.get_game_rounds()$$, '42501', null, 'anon cannot get_game_rounds');

select * from finish();
rollback;
