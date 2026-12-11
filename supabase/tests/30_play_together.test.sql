begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
create table tests.ctx (k text primary key, v text);
grant all on tests.ctx to public;
create function tests.setv(p_k text, p_v text) returns void language sql as $f$
  insert into tests.ctx values (p_k, p_v) on conflict (k) do update set v = excluded.v
$f$;
create function tests.v(p_k text) returns text language sql as $f$
  select v from tests.ctx where k = p_k
$f$;
create function tests.as_user(p_u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_u::text, true);
  execute 'set local role authenticated';
end $f$;
create function tests.as_no_user() returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role authenticated';
end $f$;
create function tests.as_anon() returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
end $f$;
create function tests.as_admin() returns void language plpgsql as $f$
begin
  execute 'reset role';
end $f$;
create function tests.mkuser(p_id uuid, p_name text) returns void language plpgsql as $f$
begin
  insert into auth.users (id, email) values (p_id, p_name || '@example.test');
  update public.profiles set display_name = p_name where id = p_id;
end $f$;
create function tests.err_detail(p_sql text) returns text language plpgsql as $f$
declare
  d text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return coalesce(d, 'none');
end $f$;
create function tests.err_hint(p_sql text) returns text language plpgsql as $f$
declare
  h text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics h = pg_exception_hint;
  return coalesce(h, 'none');
end $f$;
create function tests.remember_item_month(p_category text, p_label text) returns text language sql stable as $f$
  select case p_category
    when 'song' then (
      select to_char(date_trunc('month', s.created_at at time zone c.anchor_timezone), 'Mon YYYY')
      from public.songs s
      where s.couple_id = c.id and s.title = p_label
    )
    when 'songs' then (
      select to_char(date_trunc('month', s.created_at at time zone c.anchor_timezone), 'Mon YYYY')
      from public.songs s
      where s.couple_id = c.id and s.title = p_label
    )
    when 'memory' then (
      select to_char(date_trunc('month', coalesce(m.milestone_date::timestamp, m.created_at at time zone c.anchor_timezone)), 'Mon YYYY')
      from public.memories m
      where m.couple_id = c.id and m.caption = p_label
    )
    when 'memories' then (
      select to_char(date_trunc('month', coalesce(m.milestone_date::timestamp, m.created_at at time zone c.anchor_timezone)), 'Mon YYYY')
      from public.memories m
      where m.couple_id = c.id and m.caption = p_label
    )
    when 'letter' then (
      select to_char(date_trunc('month', l.created_at at time zone c.anchor_timezone), 'Mon YYYY')
      from public.letters l
      where l.couple_id = c.id and l.title = p_label
    )
    when 'letters' then (
      select to_char(date_trunc('month', l.created_at at time zone c.anchor_timezone), 'Mon YYYY')
      from public.letters l
      where l.couple_id = c.id and l.title = p_label
    )
    when 'doodle' then (
      select to_char(date_trunc('month', d.created_at at time zone c.anchor_timezone), 'Mon YYYY')
      from public.doodles d
      where d.couple_id = c.id and d.caption = p_label
    )
    when 'doodles' then (
      select to_char(date_trunc('month', d.created_at at time zone c.anchor_timezone), 'Mon YYYY')
      from public.doodles d
      where d.couple_id = c.id and d.caption = p_label
    )
  end
  from public.couples c
  where c.id = tests.v('couple1')::uuid
$f$;
create function tests.jsonb_contains_string(p_json jsonb, p_string text) returns boolean language sql immutable as $f$
  select exists (
    select 1 from jsonb_path_query(p_json, 'strict $.**') as nested(value)
    where nested.value = to_jsonb(p_string)
  )
$f$;

select plan(199);

select tests.mkuser(('00000000-0000-0000-0000-00000000000' || c)::uuid, 'user_' || c)
from unnest(array['a','b','c','d','e']) c;
select tests.as_admin();
update public.profiles
   set sleep_start = '00:00', sleep_end = '00:00', timezone = 'UTC'
 where id::text like '00000000-0000-0000-0000-%';

select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('invite1', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('invite1'))::text);
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select tests.setv('invite2', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select tests.setv('couple2', public.join_couple_by_code(tests.v('invite2'))::text);
select tests.as_admin();
update public.couples set anchor_timezone = 'UTC'
 where id in (tests.v('couple1')::uuid, tests.v('couple2')::uuid);
select tests.setv(
  'today',
  ((now() at time zone (select anchor_timezone from public.couples where id = tests.v('couple1')::uuid))::date)::text
);

-- Schema, RLS, and client table privileges.
select has_table('public', 'games', 'games table exists');
select has_table('public', 'game_moves', 'game_moves table exists');
select has_table('private', 'game_secrets', 'private game secrets table exists');
select has_table('public', 'game_words', 'game words catalog exists');
select has_table('public', 'ladder_puzzles', 'ladder puzzle catalog exists');
select has_table('public', 'forfeit_cards', 'forfeit card catalog exists');
select has_table('private', 'dictionary', 'private dictionary exists');
select is((select relrowsecurity from pg_class where oid = 'public.games'::regclass), true, 'games has RLS enabled');
select is((select relrowsecurity from pg_class where oid = 'public.game_moves'::regclass), true, 'game_moves has RLS enabled');
select is((select relrowsecurity from pg_class where oid = 'private.game_secrets'::regclass), true, 'game_secrets has RLS enabled');
select is((select relrowsecurity from pg_class where oid = 'public.game_words'::regclass), true, 'game_words has RLS enabled');
select is((select relrowsecurity from pg_class where oid = 'public.ladder_puzzles'::regclass), true, 'ladder_puzzles has RLS enabled');
select is((select relrowsecurity from pg_class where oid = 'public.forfeit_cards'::regclass), true, 'forfeit_cards has RLS enabled');

-- Common auth and active-pair checks run before RPC-specific input checks.
select tests.as_no_user();
select throws_ok($$select public.start_game(gen_random_uuid(), 'draw_guess', '{}')$$, 'P0001', 'UNAUTHENTICATED', 'start_game requires authentication');
select throws_ok($$select public.game_move(gen_random_uuid(), 'pick', '{}')$$, 'P0001', 'UNAUTHENTICATED', 'game_move requires authentication');
select throws_ok($$select public.cancel_game(gen_random_uuid())$$, 'P0001', 'UNAUTHENTICATED', 'cancel_game requires authentication');
select throws_ok($$select * from public.get_games(30)$$, 'P0001', 'UNAUTHENTICATED', 'get_games requires authentication');
select throws_ok($$select public.game_tally(null)$$, 'P0001', 'UNAUTHENTICATED', 'game_tally requires authentication');
select throws_ok($$select public.ladder_today()$$, 'P0001', 'UNAUTHENTICATED', 'ladder_today requires authentication');
select throws_ok($$select public.ladder_submit(array['cat','dog'])$$, 'P0001', 'UNAUTHENTICATED', 'ladder_submit requires authentication');
select throws_ok($$select public.pick_forfeit(gen_random_uuid(), null, null)$$, 'P0001', 'UNAUTHENTICATED', 'pick_forfeit requires authentication');

select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$select public.start_game(gen_random_uuid(), 'draw_guess', '{}')$$, 'P0001', 'NOT_PAIRED', 'unpaired start_game rejected');
select throws_ok($$select public.game_move(gen_random_uuid(), 'pick', '{}')$$, 'P0001', 'NOT_PAIRED', 'unpaired game_move rejected');
select throws_ok($$select public.cancel_game(gen_random_uuid())$$, 'P0001', 'NOT_PAIRED', 'unpaired cancel_game rejected');
select throws_ok($$select * from public.get_games(30)$$, 'P0001', 'NOT_PAIRED', 'unpaired get_games rejected');
select throws_ok($$select public.game_tally(null)$$, 'P0001', 'NOT_PAIRED', 'unpaired game_tally rejected');
select throws_ok($$select public.ladder_today()$$, 'P0001', 'NOT_PAIRED', 'unpaired ladder_today rejected');
select throws_ok($$select public.ladder_submit(array['cat','dog'])$$, 'P0001', 'NOT_PAIRED', 'unpaired ladder_submit rejected');
select throws_ok($$select public.pick_forfeit(gen_random_uuid(), null, null)$$, 'P0001', 'NOT_PAIRED', 'unpaired pick_forfeit rejected');

select tests.as_anon();
select throws_ok($$select public.start_game(gen_random_uuid(), 'draw_guess', '{}')$$, '42501', null, 'anon cannot execute start_game');
select throws_ok($$select public.game_move(gen_random_uuid(), 'pick', '{}')$$, '42501', null, 'anon cannot execute game_move');
select throws_ok($$select public.cancel_game(gen_random_uuid())$$, '42501', null, 'anon cannot execute cancel_game');
select throws_ok($$select * from public.get_games(30)$$, '42501', null, 'anon cannot execute get_games');
select throws_ok($$select public.game_tally(null)$$, '42501', null, 'anon cannot execute game_tally');
select throws_ok($$select public.ladder_today()$$, '42501', null, 'anon cannot execute ladder_today');
select throws_ok($$select public.ladder_submit(array['cat','dog'])$$, '42501', null, 'anon cannot execute ladder_submit');
select throws_ok($$select public.pick_forfeit(gen_random_uuid(), null, null)$$, '42501', null, 'anon cannot execute pick_forfeit');

-- Pro gating and Draw Guess setup.
select tests.as_admin();
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.start_game(gen_random_uuid(), 'remember', '{}')$$, 'P0001', 'PRO_REQUIRED', 'remember is Pro gated');
select is(tests.err_hint($$select public.start_game(gen_random_uuid(), 'remember', '{}')$$), 'game_remember', 'remember gate identifies its Pro feature');
select is(tests.err_detail($$select public.start_game(gen_random_uuid(), 'remember', '{}')$$), 'game_remember', 'remember gate detail names its Pro feature');
select throws_ok($$select public.start_game(null, 'draw_guess', '{}')$$, 'P0001', 'INVALID_ARGS', 'null game id rejected');
select throws_ok($$select public.start_game(gen_random_uuid(), 'ladder', '{}')$$, 'P0001', 'INVALID_KIND', 'ladder is not started with start_game');
select is((select count(*)::int from public.game_words where lang = 'en' and level = 'easy') > 0, true, 'easy words are seeded');
select is((select count(*)::int from public.game_words where lang = 'en' and level = 'medium') > 0, true, 'medium words are seeded');
select is((select count(*)::int from public.game_words where lang = 'en' and level = 'hard') > 0, true, 'hard words are seeded');
select tests.setv('draw_start', public.start_game('c5000000-0000-0000-0000-000000000001', 'draw_guess', '{}')::text);
select is((tests.v('draw_start')::jsonb ->> 'id'), 'c5000000-0000-0000-0000-000000000001', 'start_game returns the client id');
select is(jsonb_array_length(tests.v('draw_start')::jsonb -> 'choices'), 3, 'drawer gets three choices');
select is(
  (select count(distinct value ->> 'level')::int from jsonb_array_elements(tests.v('draw_start')::jsonb -> 'choices')),
  3,
  'choices contain one word per level'
);
select is((select state ? 'choices' from public.games where id = 'c5000000-0000-0000-0000-000000000001'), false, 'choices are absent from public game state');
select is(
  public.start_game('c5000000-0000-0000-0000-000000000001', 'draw_guess', '{}')::jsonb ->> 'id',
  'c5000000-0000-0000-0000-000000000001',
  'same client id replays idempotently'
);
select is((select count(*)::int from public.games where id = 'c5000000-0000-0000-0000-000000000001'), 1, 'idempotent start does not duplicate');
select throws_ok($$select public.start_game(gen_random_uuid(), 'draw_guess', '{}')$$, 'P0001', 'GAME_OPEN', 'second open draw game is rejected');
select throws_ok($$select * from private.game_secrets$$, '42501', null, 'authenticated cannot read game secrets');
select throws_ok($$insert into private.game_secrets (game_id, data) values ('c5000000-0000-0000-0000-000000000001', '{}')$$, '42501', null, 'authenticated cannot insert game secrets');

-- Draw and guess phases, including misses, privacy, and the winning guess.
select tests.setv('draw_word', tests.v('draw_start')::jsonb -> 'choices' -> 0 ->> 'word');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.game_move('c5000000-0000-0000-0000-000000000001', 'pick', '{"index":0}')$$, 'P0001', 'NOT_YOUR_TURN', 'partner cannot pick');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.game_move('c5000000-0000-0000-0000-000000000001', 'pick', '{"index":0}')$$, 'drawer picks a word');
select is((select state ->> 'phase' from public.games where id = 'c5000000-0000-0000-0000-000000000001'), 'draw', 'pick advances to draw phase');
select is((select not tests.jsonb_contains_string(state, tests.v('draw_word')) from public.games where id = 'c5000000-0000-0000-0000-000000000001'), true, 'word stays secret after pick');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.game_move('c5000000-0000-0000-0000-000000000001', 'draw', '{}')$$, 'P0001', 'NOT_YOUR_TURN', 'partner cannot draw');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($q$
  select public.game_move(
    'c5000000-0000-0000-0000-000000000001',
    'draw',
    jsonb_build_object(
      'strokes',
      (select jsonb_agg(jsonb_build_object('color', 'sky', 'width', 4, 'points', jsonb_build_array(jsonb_build_array(0.1, 0.2))))
         from generate_series(1, 201)),
      'fills', '[]'::jsonb
    )
  )
$q$, 'P0001', 'INVALID_MOVE', '201 strokes are rejected');
select lives_ok($$select public.game_move(
  'c5000000-0000-0000-0000-000000000001',
  'draw',
  '{"strokes":[{"color":"sky","width":4,"points":[[0.1,0.2],[0.2,0.3]]}],"fills":[]}'
)$$, 'valid strokes advance to guess phase');
select is((select state ->> 'phase' from public.games where id = 'c5000000-0000-0000-0000-000000000001'), 'guess', 'draw advances to guess phase');
select is((select turn_user from public.games where id = 'c5000000-0000-0000-0000-000000000001'), '00000000-0000-0000-0000-00000000000b'::uuid, 'guess turn goes to partner');
select is((select not tests.jsonb_contains_string(state, tests.v('draw_word')) from public.games where id = 'c5000000-0000-0000-0000-000000000001'), true, 'word stays secret after draw');
select tests.setv('draw_payload', (select payload::text from public.game_moves where game_id = 'c5000000-0000-0000-0000-000000000001' and kind = 'draw'));
select is((tests.v('draw_payload')::jsonb ? 'choices'), false, 'draw move does not include choice list');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.game_move('c5000000-0000-0000-0000-000000000001', 'guess', '{"text":"wrong"}')$$, 'P0001', 'NOT_YOUR_TURN', 'drawer cannot guess');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.game_move('c5000000-0000-0000-0000-000000000001', 'guess', jsonb_build_object('text', repeat('x', 41)))$$, 'P0001', 'INVALID_MOVE', '41 character guess is rejected');
select tests.setv('miss1', public.game_move('c5000000-0000-0000-0000-000000000001', 'guess', '{"text":"totallywrong"}')::text);
select is((tests.v('miss1')::jsonb ->> 'correct')::boolean, false, 'first wrong guess is a miss');
select tests.setv('miss2', public.game_move('c5000000-0000-0000-0000-000000000001', 'guess', '{"text":"anotherwrong"}')::text);
select is((tests.v('miss2')::jsonb ->> 'correct')::boolean, false, 'second wrong guess is a miss');
select tests.setv('miss3', public.game_move('c5000000-0000-0000-0000-000000000001', 'guess', '{"text":"stillwrong"}')::text);
select is((tests.v('miss3')::jsonb ->> 'misses')::int, 3, 'third miss is counted');
select is((select state ->> 'hint' from public.games where id = 'c5000000-0000-0000-0000-000000000001'), left(tests.v('draw_word'), 1), 'third miss reveals one leading letter');
select is((select not tests.jsonb_contains_string(state, tests.v('draw_word')) from public.games where id = 'c5000000-0000-0000-0000-000000000001'), true, 'secret word is absent from state before completion');
select is((select result is null from public.games where id = 'c5000000-0000-0000-0000-000000000001'), true, 'draw result stays private before completion');
select is((select bool_and(not tests.jsonb_contains_string(payload, tests.v('draw_word'))) from public.game_moves where game_id = 'c5000000-0000-0000-0000-000000000001'), true, 'moves do not expose the selected word before the guess');
select is(
  (select not tests.jsonb_contains_string(to_jsonb(g), tests.v('draw_word'))
     from public.get_games(100) as g where g.id = 'c5000000-0000-0000-0000-000000000001'),
  true,
  'get_games does not expose the selected word before completion'
);
select is(
  (select not (to_jsonb(g) -> 'state' ? 'choices')
     from public.get_games(100) as g where g.id = 'c5000000-0000-0000-0000-000000000001'),
  true,
  'get_games output does not expose the choice list'
);
select is(
  (select bool_and(not (payload ? 'choices')) from public.game_moves where game_id = 'c5000000-0000-0000-0000-000000000001'),
  true,
  'game_moves do not expose the choice list'
);
select is((public.game_move(
  'c5000000-0000-0000-0000-000000000001', 'guess', jsonb_build_object('text', tests.v('draw_word'))
)->>'correct')::boolean, true, 'correct guess completes the game');
select is((select status from public.games where id = 'c5000000-0000-0000-0000-000000000001'), 'done', 'correct guess sets done status');
select is((select (result ->> 'guesses')::int from public.games where id = 'c5000000-0000-0000-0000-000000000001'), 4, 'result includes the total guess count');
select throws_ok($$select public.game_move('c5000000-0000-0000-0000-000000000001', 'guess', '{"text":"again"}')$$, 'P0001', 'GAME_OVER', 'completed game rejects moves');
select tests.as_admin();
select is((select count(*)::int > 0 from public.notification_outbox where kind = 'game' and recipient_id = '00000000-0000-0000-0000-00000000000b' and payload ->> 'game_id' = 'c5000000-0000-0000-0000-000000000001'), true, 'drawing turn handoff notifies the partner');

-- A separate Draw Guess can be given up and does not count as a team draw.
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('giveup_start', public.start_game('c5000000-0000-0000-0000-000000000002', 'draw_guess', '{}')::text);
select lives_ok($$select public.game_move('c5000000-0000-0000-0000-000000000002', 'pick', '{"index":1}')$$, 'second game picks a word');
select lives_ok($$select public.game_move(
  'c5000000-0000-0000-0000-000000000002',
  'draw',
  '{"strokes":[{"color":"rose","width":3,"points":[[0.2,0.2]]}],"fills":[]}'
)$$, 'second game accepts a drawing');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.game_move('c5000000-0000-0000-0000-000000000002', 'give_up', '{}')$$, 'guesser can give up');
select is((select status from public.games where id = 'c5000000-0000-0000-0000-000000000002'), 'done', 'give up finishes the game');
select is((select (result ->> 'gave_up')::boolean from public.games where id = 'c5000000-0000-0000-0000-000000000002'), true, 'give up is recorded in result');
select is((select result ? 'guesses' and result -> 'guesses' = 'null'::jsonb from public.games where id = 'c5000000-0000-0000-0000-000000000002'), true, 'give up has a null guess count');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.start_game('c5000000-0000-0000-0000-000000000004', 'draw_guess', '{}');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.cancel_game('c5000000-0000-0000-0000-000000000004')$$, 'partner can cancel an open draw game');

-- Cross-couple reads and mutations are hidden as not found.
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select is((select count(*)::int from public.games where couple_id = tests.v('couple1')::uuid), 0, 'other couple cannot select couple one games');
select is((select count(*)::int from public.get_games(100) where couple_id = tests.v('couple1')::uuid), 0, 'get_games is couple scoped');
select throws_ok($$select public.game_move('c5000000-0000-0000-0000-000000000001', 'guess', '{}')$$, 'P0001', 'GAME_NOT_FOUND', 'other couple game_move returns not found');
select throws_ok($$select public.cancel_game('c5000000-0000-0000-0000-000000000001')$$, 'P0001', 'GAME_NOT_FOUND', 'other couple cancel_game returns not found');

-- Remember us? uses couple history and keeps submitted answers private.
select tests.as_admin();
select public.svc_apply_entitlement(
  '00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days',
  'couple_pro_monthly', 'app_store', 'normal', false
);
insert into public.memories (id, couple_id, user_id, kind, caption, milestone_date, created_at)
values (
  'c5200000-0000-0000-0000-000000000003',
  tests.v('couple1')::uuid,
  '00000000-0000-0000-0000-00000000000a',
  'milestone',
  null,
  (date_trunc('month', now()) - interval '6 months')::date,
  date_trunc('month', now()) - interval '5 months'
);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.start_game(gen_random_uuid(), 'remember', '{}')$$, 'P0001', 'NOT_ENOUGH_HISTORY', 'Pro remember requires enough history');
select is(
  tests.err_detail($$select public.start_game(gen_random_uuid(), 'remember', '{}')$$)::jsonb,
  '{"songs":0,"memories":0,"letters":0,"doodles":0}'::jsonb,
  'insufficient history detail includes per-source counts'
);
select tests.as_admin();
insert into public.songs (id, couple_id, sender_id, recipient_id, provider, url, title, opened_at, created_at)
values
  ('c5100000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'spotify', 'https://open.spotify.com/track/one', 'First song', now(), date_trunc('month', now()) - interval '5 months');
insert into public.memories (id, couple_id, user_id, kind, caption, milestone_date, created_at)
values
  ('c5200000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'milestone', 'First memory', (date_trunc('month', now()) - interval '8 months')::date, date_trunc('month', now()) - interval '4 months'),
  ('c5200000-0000-0000-0000-000000000002', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'milestone', 'Second memory', null, date_trunc('month', now()) - interval '3 months');
insert into public.letters (id, couple_id, author_id, recipient_id, title, unlock_type, opened_at, created_at)
values
  ('c5300000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'A letter', 'feeling', now(), date_trunc('month', now()) - interval '2 months');
insert into public.letter_bodies (letter_id, body)
values
  ('c5300000-0000-0000-0000-000000000001', 'A note we want to remember');
insert into public.doodles (id, couple_id, sender_id, recipient_id, kind, photo_path, caption, created_at)
values
  ('c5400000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', 'photo', 'test/photo.jpg', 'A doodle', date_trunc('month', now()) - interval '1 month');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('remember_start', public.start_game('c5000000-0000-0000-0000-000000000003', 'remember', '{}')::text);
select is(jsonb_array_length((select state -> 'questions' from public.games where id = 'c5000000-0000-0000-0000-000000000003')), 5, 'remember creates five questions');
select is((select state ? 'answers' from public.games where id = 'c5000000-0000-0000-0000-000000000003'), false, 'correct answers are absent from public state');
select is(
  (select bool_and(coalesce(
    q.value ? 'i'
    and jsonb_typeof(q.value -> 'i') = 'number'
    and jsonb_typeof(q.value -> 'item') = 'object'
    and jsonb_typeof(q.value -> 'item' -> 'category') = 'string'
    and jsonb_typeof(q.value -> 'item' -> 'label') = 'string'
    and q.value -> 'item' ->> 'label' <> ''
    and q.value ->> 'prompt' = case q.value -> 'item' ->> 'category'
      when 'song' then 'When did we share this song?'
      when 'songs' then 'When did we share this song?'
      when 'memory' then 'When did we save this memory?'
      when 'memories' then 'When did we save this memory?'
      when 'letter' then 'When did we write this letter?'
      when 'letters' then 'When did we write this letter?'
      when 'doodle' then 'When did we make this doodle?'
      when 'doodles' then 'When did we make this doodle?'
    end,
    false
  )) from public.games g, jsonb_array_elements(g.state -> 'questions') q
    where g.id = 'c5000000-0000-0000-0000-000000000003'),
  true,
  'remember questions include categorized items and matching prompts'
);
select is(
  (select bool_and(
    jsonb_array_length(q.value -> 'options') between 2 and 4
    and (select bool_and((option.value #>> '{}') ~ '^[A-Z][a-z]{2} [0-9]{4}$')
         from jsonb_array_elements(q.value -> 'options') option(value))
    and jsonb_array_length(q.value -> 'options') = (
      select count(distinct option.value)::int from jsonb_array_elements(q.value -> 'options') option(value)
    )
  ) from public.games g, jsonb_array_elements(g.state -> 'questions') q
    where g.id = 'c5000000-0000-0000-0000-000000000003'),
  true,
  'remember options have two to four distinct month labels'
);
select is(
  (select bool_and(
    (select bool_and(to_date(option.value #>> '{}', 'Mon YYYY')
                    <= date_trunc('month', now() at time zone c.anchor_timezone)::date)
       from jsonb_array_elements(q.value -> 'options') option(value))
  ) from public.games g
    join public.couples c on c.id = g.couple_id
    cross join jsonb_array_elements(g.state -> 'questions') q
    where g.id = 'c5000000-0000-0000-0000-000000000003'),
  true,
  'remember options are never in a future month (0037 shuffles their order)'
);
select is(
  (select bool_and(exists (
    select 1
    from jsonb_array_elements(q.value -> 'options') option(value)
    where option.value = to_jsonb(tests.remember_item_month(q.value -> 'item' ->> 'category', q.value -> 'item' ->> 'label'))
  )) from public.games g, jsonb_array_elements(g.state -> 'questions') q
    where g.id = 'c5000000-0000-0000-0000-000000000003'),
  true,
  'each remembered item month appears among its options'
);
select tests.as_admin();
select is(
  (select bool_and(coalesce(
    (g.state -> 'questions' -> (q.value ->> 'i')::int -> 'options'
      -> ((s.data -> 'answers' ->> (q.value ->> 'i')::int)::int) #>> '{}')
      = tests.remember_item_month(q.value -> 'item' ->> 'category', q.value -> 'item' ->> 'label'),
    false
  )) from public.games g
    join private.game_secrets s on s.game_id = g.id
    cross join jsonb_array_elements(g.state -> 'questions') q
    where g.id = 'c5000000-0000-0000-0000-000000000003'),
  true,
  'private remember answer indexes point to each item month'
);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.game_move('c5000000-0000-0000-0000-000000000003', 'answer', '{"answers":[0,0,0,0,0]}')$$, 'first partner submits answers');
select throws_ok($$select public.game_move('c5000000-0000-0000-0000-000000000003', 'answer', '{"answers":[0,0,0,0,0]}')$$, 'P0001', 'ALREADY_SUBMITTED', 'same partner cannot answer twice');
select is((select payload from public.game_moves where game_id = 'c5000000-0000-0000-0000-000000000003' and kind = 'answer' limit 1), '{}'::jsonb, 'answer move payload is empty');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select result is null from public.games where id = 'c5000000-0000-0000-0000-000000000003'), true, 'remember result waits for both answers');
select lives_ok($$select public.game_move('c5000000-0000-0000-0000-000000000003', 'answer', '{"answers":[0,0,0,0,0]}')$$, 'second partner submits answers');
select is((select status from public.games where id = 'c5000000-0000-0000-0000-000000000003'), 'done', 'both answers finish remember');
select ok((select result ? 'correct' and result ? 'scores' and result ? 'both_right' from public.games where id = 'c5000000-0000-0000-0000-000000000003'), 'remember result has the specified summary keys');
select is(
  (select (result -> 'scores' ->> '00000000-0000-0000-0000-00000000000a')::int between 0 and 5
     from public.games where id = 'c5000000-0000-0000-0000-000000000003'),
  true,
  'remember score is an integer in range for player a'
);
select is(
  (select (result -> 'scores' ->> '00000000-0000-0000-0000-00000000000b')::int between 0 and 5
     from public.games where id = 'c5000000-0000-0000-0000-000000000003'),
  true,
  'remember score is an integer in range for player b'
);
select is(
  (select (result ->> 'both_right')::int between 0 and 5 from public.games where id = 'c5000000-0000-0000-0000-000000000003'),
  true,
  'remember both_right is an integer in range'
);
select tests.as_admin();
select is((select count(*)::int > 0 from public.notification_outbox where kind = 'game' and recipient_id = '00000000-0000-0000-0000-00000000000b' and payload ->> 'game_id' = 'c5000000-0000-0000-0000-000000000003'), true, 'remember start notifies partner');
select is((select count(*)::int > 0 from public.notification_outbox where kind = 'game' and recipient_id = '00000000-0000-0000-0000-00000000000a' and payload ->> 'game_id' = 'c5000000-0000-0000-0000-000000000003'), true, 'remember completion notifies first submitter');
select is(private.notify_category('game'), 'games', 'game notification category is games');

-- A repeated label spanning months is excluded from a Remember item pool.
select tests.as_admin();
insert into public.songs (id, couple_id, sender_id, recipient_id, provider, url, title, opened_at, created_at)
values
  ('c5110000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'spotify', 'https://open.spotify.com/track/repeat1', 'Repeated song', now(), date_trunc('month', now()) - interval '2 months'),
  ('c5110000-0000-0000-0000-000000000002', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', 'youtube', 'https://youtu.be/repeat2', 'Repeated song', now(), date_trunc('month', now()));
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('remember_repeated_start', public.start_game('c5000000-0000-0000-0000-000000000005', 'remember', '{}')::text);
select is(
  (select not exists (
    select 1 from jsonb_array_elements(state -> 'questions') q
    where q.value -> 'item' ->> 'label' = 'Repeated song'
  ) from public.games where id = 'c5000000-0000-0000-0000-000000000005'),
  true,
  'repeated song label is excluded from Remember questions'
);

-- Five raw rows with one label in multiple months leave too few usable items.
select tests.as_admin();
update public.couples set is_premium = true where id = tests.v('couple2')::uuid;
insert into public.songs (id, couple_id, sender_id, recipient_id, provider, url, title, opened_at, created_at)
values
  ('c5120000-0000-0000-0000-000000000001', tests.v('couple2')::uuid, '00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000e', 'spotify', 'https://open.spotify.com/track/duplicate1', 'Same monthly label', now(), date_trunc('month', now()) - interval '3 months'),
  ('c5120000-0000-0000-0000-000000000002', tests.v('couple2')::uuid, '00000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000d', 'youtube', 'https://youtu.be/duplicate2', 'Same monthly label', now(), date_trunc('month', now()) - interval '3 months'),
  ('c5120000-0000-0000-0000-000000000003', tests.v('couple2')::uuid, '00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000e', 'apple', 'https://music.apple.com/track/duplicate3', 'Same monthly label', now(), date_trunc('month', now()) - interval '2 months'),
  ('c5120000-0000-0000-0000-000000000004', tests.v('couple2')::uuid, '00000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000d', 'spotify', 'https://open.spotify.com/track/duplicate4', 'Same monthly label', now(), date_trunc('month', now()) - interval '2 months'),
  ('c5120000-0000-0000-0000-000000000005', tests.v('couple2')::uuid, '00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000e', 'youtube', 'https://youtu.be/duplicate5', 'Same monthly label', now(), date_trunc('month', now()) - interval '2 months');
select is((select count(*)::int from public.songs where couple_id = tests.v('couple2')::uuid and title = 'Same monthly label'), 5, 'too-few fixture has five raw song rows');
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select throws_ok($$select public.start_game('c5000000-0000-0000-0000-000000000006', 'remember', '{}')$$, 'P0001', 'NOT_ENOUGH_HISTORY', 'fewer than five usable items reject Remember');

-- Ladder validation, hidden submissions, winner, and tied result.
-- The real ladder data (0038) is removed inside this rolled-back test so the fixtures below control the day and the dictionary.
select tests.as_admin();
delete from public.ladder_puzzles where lang = 'en';
delete from private.dictionary where lang = 'en';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.ladder_today()$$, 'P0001', 'NO_PUZZLE_TODAY', 'no puzzle today is reported');
select tests.as_admin();
insert into public.ladder_puzzles (lang, day, num, start_word, end_word, min_steps)
values ('en', tests.v('today')::date, 42, 'cat', 'dog', 3),
       ('en', tests.v('today')::date + 1, 43, 'cat', 'dog', 3);
insert into private.dictionary (lang, word)
values ('en', 'cot'), ('en', 'bat'), ('en', 'bot'), ('en', 'bog'), ('en', 'dot')
on conflict do nothing;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((public.ladder_today() ->> 'num')::int, 42, 'ladder_today returns the anchor-timezone puzzle');
select is((select count(*)::int from public.ladder_puzzles where day > tests.v('today')::date), 0, 'future ladder puzzle is hidden');
select is((select count(*)::int > 0 from public.game_words where lang = 'en'), true, 'authenticated users can read game words');
select is((select count(*)::int > 0 from public.forfeit_cards), true, 'authenticated users can read forfeit cards');
select is(tests.err_detail($$select public.ladder_submit(array['bat','bot','bog','dog'])$$), '0', 'wrong start detail identifies index zero');
select is(tests.err_detail($$select public.ladder_submit(array['cat','dot','dog'])$$), '1', 'two-letter change detail identifies its word index');
select is(tests.err_detail($$select public.ladder_submit(array['cat','cot','cog','dog'])$$), '2', 'missing dictionary word detail identifies its index');
select tests.as_admin();
insert into private.dictionary (lang, word) values ('en', 'cog') on conflict do nothing;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(tests.err_detail($$select public.ladder_submit(array['cat','cot','cog','dig'])$$), '3', 'wrong end detail identifies its index');
select lives_ok($$select public.ladder_submit(array['cat','cot','cog','dog'])$$, 'first partner submits valid ladder chain');
select is((public.ladder_today() -> 'mine'), '{"steps":3}'::jsonb, 'first solver sees their step count');
select tests.setv('ladder1', (select id::text from public.games where couple_id = tests.v('couple1')::uuid and kind = 'ladder'));
select throws_ok($$select public.ladder_submit(array['cat','cot','cog','dog'])$$, 'P0001', 'ALREADY_SUBMITTED', 'ladder submit is once per player');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((public.ladder_today() -> 'mine')::text, 'null', 'partner ladder steps are not theirs');
select is((public.ladder_today() -> 'result')::text, 'null', 'ladder result hidden before both finish');
select is((select result is null from public.games where id = tests.v('ladder1')::uuid), true, 'game row does not reveal partner steps early');
select is((select bool_and(payload = '{}'::jsonb) from public.game_moves where game_id = tests.v('ladder1')::uuid), true, 'ladder moves do not expose steps');
select throws_ok(format($$select public.cancel_game(%L)$$, tests.v('ladder1')), 'P0001', 'INVALID_KIND', 'ladder cannot be cancelled');
select lives_ok($$select public.ladder_submit(array['cat','bat','bot','bog','dog'])$$, 'second partner submits longer valid ladder chain');
select is((select status from public.games where id = tests.v('ladder1')::uuid), 'done', 'both ladder submissions finish game');
select is((select result ->> 'winner' from public.games where id = tests.v('ladder1')::uuid), '00000000-0000-0000-0000-00000000000a', 'shorter ladder wins');
select ok((select (result -> 'counts' ->> '00000000-0000-0000-0000-00000000000a')::int < (result -> 'counts' ->> '00000000-0000-0000-0000-00000000000b')::int from public.games where id = tests.v('ladder1')::uuid), 'ladder counts preserve relative chain length');
select is((public.ladder_today() -> 'result')::text <> 'null', true, 'ladder result is revealed after both finish');

select tests.as_admin();
select is((select count(*)::int > 0 from public.notification_outbox where kind = 'game' and recipient_id = '00000000-0000-0000-0000-00000000000b' and payload ->> 'game_id' = tests.v('ladder1')), true, 'first ladder submit notifies partner');
select is((select count(*)::int > 0 from public.notification_outbox where kind = 'game' and recipient_id = '00000000-0000-0000-0000-00000000000a' and payload ->> 'game_id' = tests.v('ladder1')), true, 'completed ladder notifies first submitter');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok(format($$select public.pick_forfeit(%L, 'sing_voice', null)$$, tests.v('ladder1')), 'P0001', 'NOT_YOUR_TURN', 'loser cannot pick the winner''s forfeit');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok(format($$select public.pick_forfeit(%L, null, null)$$, tests.v('ladder1')), 'P0001', 'INVALID_ARGS', 'forfeit requires exactly one choice');
select throws_ok(format($$select public.pick_forfeit(%L, 'sing_voice', 'Custom text')$$, tests.v('ladder1')), 'P0001', 'INVALID_ARGS', 'forfeit rejects both choice types');
select throws_ok(format($$select public.pick_forfeit(%L, 'unknown', null)$$, tests.v('ladder1')), 'P0001', 'INVALID_CARD', 'unknown forfeit card rejected');
select tests.as_admin();
select tests.setv('forfeit_notice_count_before', (
  select count(*)::text from public.notification_outbox
  where kind = 'game' and recipient_id = '00000000-0000-0000-0000-00000000000b'
    and payload ->> 'game_id' = tests.v('ladder1')
));
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok(format($$select public.pick_forfeit(%L, 'sing_voice', null)$$, tests.v('ladder1')), 'winner can choose a catalog card');
select tests.as_admin();
select is(
  (select count(*)::int from public.notification_outbox
   where kind = 'game' and recipient_id = '00000000-0000-0000-0000-00000000000b'
     and payload ->> 'game_id' = tests.v('ladder1')) - tests.v('forfeit_notice_count_before')::int,
  1,
  'forfeit sends exactly one new game notification'
);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok(format($$select public.pick_forfeit(%L, 'sing_voice', null)$$, tests.v('ladder1')), 'P0001', 'FORFEIT_PICKED', 'forfeit can only be chosen once');
select is((select result -> 'forfeit' ->> 'card' from public.games where id = tests.v('ladder1')::uuid), 'sing_voice', 'card is stored on the game result');
select tests.as_admin();
select is((select count(*)::int > 0 from public.notification_outbox where kind = 'game' and recipient_id = '00000000-0000-0000-0000-00000000000b' and payload ->> 'game_id' = tests.v('ladder1')), true, 'forfeit also notifies the other partner');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((public.game_tally() ->> 'team_draws')::int, 1, 'tally counts winning draws but excludes give up');
select is((public.game_tally() -> 'ladder_wins' ->> '00000000-0000-0000-0000-00000000000a')::int, 1, 'tally counts ladder wins');
select is((public.game_tally() ->> 'ladder_ties')::int, 0, 'tally records no ladder tie');

-- Couple two completes a tie; steps remain private until both submit.
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select lives_ok($$select public.ladder_submit(array['cat','cot','cog','dog'])$$, 'first couple two solver submits');
select tests.setv('ladder2', (select id::text from public.games where couple_id = tests.v('couple2')::uuid and kind = 'ladder'));
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select is((public.ladder_today() -> 'mine')::text, 'null', 'second couple has no personal chain yet');
select is((public.ladder_today() -> 'result')::text, 'null', 'second couple cannot see result before both finish');
select is((select result is null from public.games where id = tests.v('ladder2')::uuid), true, 'game table hides the first chain');
select is((select bool_and(payload = '{}'::jsonb) from public.game_moves where game_id = tests.v('ladder2')::uuid), true, 'game_moves keeps ladder chains private');
select lives_ok($$select public.ladder_submit(array['cat','cot','cog','dog'])$$, 'second couple solver submits matching chain');
select is((select result -> 'winner' from public.games where id = tests.v('ladder2')::uuid), 'null'::jsonb, 'equal chains produce no winner');
select throws_ok(format($$select public.pick_forfeit(%L, 'sing_voice', null)$$, tests.v('ladder2')), 'P0001', 'NOT_YOUR_TURN', 'a tied game has no forfeit winner');
select is((public.game_tally() ->> 'ladder_ties')::int, 1, 'tally counts a ladder tie');

-- Custom forfeit Pro gate and success use a separate completed ladder fixture.
select tests.as_admin();
insert into public.games (id, couple_id, kind, status, created_by, ladder_day, result, created_at, finished_at)
values (
  'c5600000-0000-0000-0000-000000000001',
  tests.v('couple2')::uuid,
  'ladder',
  'done',
  '00000000-0000-0000-0000-00000000000d',
  date_trunc('month', tests.v('today')::date)::date - 1,
  jsonb_build_object(
    'num', 42,
    'steps', jsonb_build_object('00000000-0000-0000-0000-00000000000d', jsonb_build_array('cat','cot','cog','dog')),
    'counts', jsonb_build_object('00000000-0000-0000-0000-00000000000d', 3),
    'winner', '00000000-0000-0000-0000-00000000000d'
  ),
  date_trunc('month', tests.v('today')::date)::timestamptz - interval '1 month' + interval '1 day',
  date_trunc('month', tests.v('today')::date)::timestamptz - interval '1 month' + interval '1 day'
);
update public.couples set is_premium = false where id = tests.v('couple2')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select throws_ok($$select public.pick_forfeit('c5600000-0000-0000-0000-000000000001', null, 'Plan a picnic')$$, 'P0001', 'PRO_REQUIRED', 'custom forfeit is Pro gated');
select is(tests.err_hint($$select public.pick_forfeit('c5600000-0000-0000-0000-000000000001', null, 'Plan a picnic')$$), 'forfeit_custom', 'custom forfeit hint names the Pro feature');
select is(tests.err_detail($$select public.pick_forfeit('c5600000-0000-0000-0000-000000000001', null, 'Plan a picnic')$$), 'forfeit_custom', 'custom forfeit detail names its Pro feature');
select tests.as_admin();
update public.couples set is_premium = true where id = tests.v('couple2')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select lives_ok($$select public.pick_forfeit('c5600000-0000-0000-0000-000000000001', null, 'Plan a picnic')$$, 'Pro winner can choose custom forfeit');
select is((select result -> 'forfeit' ->> 'custom' from public.games where id = 'c5600000-0000-0000-0000-000000000001'), 'Plan a picnic', 'custom forfeit is saved');

-- Client write boundaries and private catalogs.
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select * from private.dictionary$$, '42501', null, 'authenticated cannot read dictionary');
select throws_ok($$insert into private.dictionary (lang, word) values ('en', 'secret')$$, '42501', null, 'authenticated cannot insert dictionary words');
select throws_ok($$update private.dictionary set word = 'secret' where lang = 'en' and word = 'cot'$$, '42501', null, 'authenticated cannot update dictionary');
select throws_ok($$delete from private.dictionary where lang = 'en' and word = 'cot'$$, '42501', null, 'authenticated cannot delete dictionary');
select throws_ok($$update private.game_secrets set data = '{}' where game_id = 'c5000000-0000-0000-0000-000000000001'$$, '42501', null, 'authenticated cannot update game secrets');
select throws_ok($$delete from private.game_secrets where game_id = 'c5000000-0000-0000-0000-000000000001'$$, '42501', null, 'authenticated cannot delete game secrets');
select throws_ok($$insert into public.games (id, couple_id, kind, created_by) values (gen_random_uuid(), tests.v('couple1')::uuid, 'draw_guess', '00000000-0000-0000-0000-00000000000a')$$, '42501', null, 'authenticated cannot insert games');
select throws_ok($$update public.games set status = 'cancelled' where id = 'c5000000-0000-0000-0000-000000000001'$$, '42501', null, 'authenticated cannot update games');
select throws_ok($$delete from public.games where id = 'c5000000-0000-0000-0000-000000000001'$$, '42501', null, 'authenticated cannot delete games');
select throws_ok($$insert into public.game_moves (game_id, couple_id, user_id, kind) values ('c5000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'pick')$$, '42501', null, 'authenticated cannot insert game moves');
select throws_ok($$update public.game_moves set payload = '{}' where game_id = 'c5000000-0000-0000-0000-000000000001'$$, '42501', null, 'authenticated cannot update game moves');
select throws_ok($$delete from public.game_moves where game_id = 'c5000000-0000-0000-0000-000000000001'$$, '42501', null, 'authenticated cannot delete game moves');

-- Realtime helper only reports a room belonging to the caller's couple.
select tests.as_admin();
insert into public.draw_sessions (id, couple_id, started_by, started_at)
values
  ('c5700000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', now());
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select is(private.live_draw_open(tests.v('couple1')::uuid), false, 'Realtime helper hides couple one room from couple two');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(private.live_draw_open(tests.v('couple1')::uuid), true, 'Realtime helper sees own open draw room');

-- Authenticated couple scoping and anon table/RPC restrictions.
select is((select count(*)::int from public.games where couple_id = tests.v('couple1')::uuid), 6, 'members can read their games');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select tests.as_anon();
select throws_ok($$select count(*) from public.games$$, '42501', null, 'anon cannot select games');
select throws_ok($$select count(*) from public.game_moves$$, '42501', null, 'anon cannot select game moves');

-- A user with 60 moves today is rate limited on the next accepted move.
select tests.as_admin();
delete from public.game_moves
 where user_id = '00000000-0000-0000-0000-00000000000a'
   and (created_at at time zone (select anchor_timezone from public.couples where id = tests.v('couple1')::uuid))::date = tests.v('today')::date;
insert into public.games (id, couple_id, kind, created_by, turn_user, state)
values (
  'c5800000-0000-0000-0000-000000000001',
  tests.v('couple1')::uuid,
  'draw_guess',
  '00000000-0000-0000-0000-00000000000a',
  '00000000-0000-0000-0000-00000000000a',
  '{"phase":"pick","drawer":"00000000-0000-0000-0000-00000000000a","misses":0,"hint":""}'
);
insert into public.game_moves (game_id, couple_id, user_id, kind, payload, created_at)
select 'c5800000-0000-0000-0000-000000000001',
       tests.v('couple1')::uuid,
       '00000000-0000-0000-0000-00000000000a',
       'pick',
       '{}'::jsonb,
       now()
from generate_series(1, 60);
select is((select count(*)::int from public.game_moves where game_id = 'c5800000-0000-0000-0000-000000000001'), 60, 'rate-limit fixture contains 60 moves');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.game_move('c5800000-0000-0000-0000-000000000001', 'pick', '{"index":0}')$$, 'P0001', 'RATE_LIMITED', '61st move today is rate limited');

-- Archived couples keep only each ex-partner's authored games and moves readable.
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select tests.setv('archived_d_game', public.start_game('c5900000-0000-0000-0000-000000000001', 'draw_guess', '{}')::text);
select tests.setv('archived_d_word', tests.v('archived_d_game')::jsonb -> 'choices' -> 0 ->> 'word');
select public.game_move('c5900000-0000-0000-0000-000000000001', 'pick', '{"index":0}');
select public.game_move('c5900000-0000-0000-0000-000000000001', 'draw', '{"strokes":[{"color":"sky","width":4,"points":[[0.1,0.2]]}],"fills":[]}');
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select public.game_move('c5900000-0000-0000-0000-000000000001', 'guess', jsonb_build_object('text', tests.v('archived_d_word')));
select tests.setv('archived_e_game', public.start_game('c5900000-0000-0000-0000-000000000002', 'draw_guess', '{}')::text);
select tests.setv('archived_e_word', tests.v('archived_e_game')::jsonb -> 'choices' -> 0 ->> 'word');
select public.game_move('c5900000-0000-0000-0000-000000000002', 'pick', '{"index":0}');
select public.game_move('c5900000-0000-0000-0000-000000000002', 'draw', '{"strokes":[{"color":"rose","width":3,"points":[[0.2,0.2]]}],"fills":[]}');
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select public.game_move('c5900000-0000-0000-0000-000000000002', 'guess', jsonb_build_object('text', tests.v('archived_e_word')));
select public.unpair_couple();
select is((select count(*)::int from public.games where id = 'c5900000-0000-0000-0000-000000000001'), 1, 'archived d can select their own game');
select is((select count(*)::int from public.games where id = 'c5900000-0000-0000-0000-000000000002'), 0, 'archived d cannot select e game');
select is((select count(*)::int from public.get_games(100) where id = 'c5900000-0000-0000-0000-000000000001'), 1, 'archived get_games returns d game');
select is((select count(*)::int from public.get_games(100) where id = 'c5900000-0000-0000-0000-000000000002'), 0, 'archived get_games hides e game from d');
select is((select count(*)::int > 0 from public.game_moves where couple_id = tests.v('couple2')::uuid and user_id = '00000000-0000-0000-0000-00000000000d'), true, 'archived d can select their own moves');
select is((select count(*)::int from public.game_moves where couple_id = tests.v('couple2')::uuid and user_id = '00000000-0000-0000-0000-00000000000e'), 0, 'archived d cannot select e moves');
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select is((select count(*)::int from public.games where id = 'c5900000-0000-0000-0000-000000000002'), 1, 'archived e can select their own game');
select is((select count(*)::int from public.games where id = 'c5900000-0000-0000-0000-000000000001'), 0, 'archived e cannot select d game');
select is((select count(*)::int from public.get_games(100) where id = 'c5900000-0000-0000-0000-000000000002'), 1, 'archived get_games returns e game');
select is((select count(*)::int from public.get_games(100) where id = 'c5900000-0000-0000-0000-000000000001'), 0, 'archived get_games hides d game from e');
select is((select count(*)::int > 0 from public.game_moves where couple_id = tests.v('couple2')::uuid and user_id = '00000000-0000-0000-0000-00000000000e'), true, 'archived e can select their own moves');
select is((select count(*)::int from public.game_moves where couple_id = tests.v('couple2')::uuid and user_id = '00000000-0000-0000-0000-00000000000d'), 0, 'archived e cannot select d moves');

select * from finish();
rollback;
