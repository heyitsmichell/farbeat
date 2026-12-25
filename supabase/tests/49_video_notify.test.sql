-- The little videos notification switch (migration 20261225000057)
begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
create function tests.as_user(p_u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_u::text, true);
  execute 'set local role authenticated';
end $f$;
create function tests.mkuser(p_id uuid, p_name text) returns void language plpgsql as $f$
begin
  insert into auth.users (id, email) values (p_id, p_name || '@example.test');
  update public.profiles set display_name = p_name where id = p_id;
end $f$;
grant execute on all functions in schema tests to public;

select plan(16);

-- mapping
select is(private.notify_category('video'), 'videos', 'video has its own switch');
select is(private.notify_category('voice'), 'voice', 'voice is unchanged');
select results_eq(
  $t$select k, private.notify_category(k) from unnest(array[
    'tap','heartbeat','hug','touch','tuck_in','letter_sent','letter_opened','prompt_answered','doodle','memory_added','song','draw',
    'listen_invite','listen_jam','vibe','vibe_urgent','call_proposal','visit_live_activity','visit_planned','fund_milestone',
    'ritual','game_round','date_match','focus','listen_date','date_planned','date_reminder','date_started','game','digest',
    'entitlement_refresh','weather_updated','trial_reminder']) with ordinality u(k, n) order by n$t$,
  $t$values ('tap','hearts'),('heartbeat','hearts'),('hug','hearts'),('touch','hearts'),('tuck_in','hearts'),('letter_sent','hearts'),
    ('letter_opened','hearts'),('prompt_answered','prompt'),('doodle','doodles'),('memory_added','doodles'),('song','doodles'),
    ('draw','doodles'),('listen_invite','doodles'),('listen_jam','doodles'),('vibe','call'),('vibe_urgent','call'),
    ('call_proposal','call'),('visit_live_activity','visit'),('visit_planned','visit'),('fund_milestone','visit'),('ritual','rituals'),
    ('game_round','rituals'),('date_match','rituals'),('focus','rituals'),('listen_date','rituals'),('date_planned','rituals'),
    ('date_reminder','rituals'),('date_started','rituals'),('game','games'),('digest','digest'),('entitlement_refresh',null),
    ('weather_updated',null),('trial_reminder',null)$t$,
  'every other kind is unchanged');

-- saving
select tests.mkuser('00000000-0000-0000-0049-0000000000a1', 'vn_a');
select tests.mkuser('00000000-0000-0000-0049-0000000000b1', 'vn_b');
select tests.mkuser('00000000-0000-0000-0049-0000000000c1', 'vn_c');
select tests.as_user('00000000-0000-0000-0049-0000000000a1');
select public.set_my_prefs('{"notify":{"videos":false,"bogus":false},"bogus":true}'::jsonb);
select is((select prefs from public.user_prefs where user_id = '00000000-0000-0000-0049-0000000000a1'),
  '{"notify": {"videos": false}}'::jsonb, 'videos is saved and read back; unknown keys are ignored');
reset role;
select tests.as_user('00000000-0000-0000-0049-0000000000b1');
select public.set_my_prefs('{"notify":{"voice":false}}'::jsonb);
reset role;
select tests.as_user('00000000-0000-0000-0049-0000000000c1');
select public.set_my_prefs('{"notify":{"voice":false,"videos":true}}'::jsonb);
reset role;

-- delivery: a has videos off, b has only voice off
insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key) values
  ('00000000-0000-0000-0049-0000000000a1', 'video', 'V', 'b', '{}'::jsonb, false, 'vn1'),
  ('00000000-0000-0000-0049-0000000000b1', 'video', 'V', 'b', '{}'::jsonb, false, 'vn2');
create temp table claimed on commit drop as select * from public.svc_claim_due_notifications(100);
select is((select count(*)::int from claimed where collapse_key = 'vn1'), 0, 'videos off holds the video push back');
select is((select count(*)::int from claimed where collapse_key = 'vn2'), 1, 'only voice off lets it go out');

-- the one-off copy, the same statement as in the migration
update public.user_prefs set prefs = jsonb_set(prefs, '{notify,videos}', 'false'::jsonb)
 where prefs -> 'notify' -> 'voice' = 'false'::jsonb and not (prefs -> 'notify') ? 'videos';
select is((select prefs -> 'notify' from public.user_prefs where user_id = '00000000-0000-0000-0049-0000000000b1'),
  '{"voice": false, "videos": false}'::jsonb, 'voice off is copied to videos');
select is((select prefs -> 'notify' from public.user_prefs where user_id = '00000000-0000-0000-0049-0000000000c1'),
  '{"voice": false, "videos": true}'::jsonb, 'a videos choice already made is kept');

-- games and the hidden tally
select tests.as_user('00000000-0000-0000-0049-0000000000a1');
select public.set_my_prefs('{"notify":{"games":false},"hide_game_tally":true}'::jsonb);
select is((select prefs from public.user_prefs where user_id = '00000000-0000-0000-0049-0000000000a1'),
  '{"notify": {"videos": false, "games": false}, "hide_game_tally": true}'::jsonb, 'games and hide_game_tally are saved');
select public.set_my_prefs('{"hide_game_tally":"no"}'::jsonb);
select is((select prefs -> 'hide_game_tally' from public.user_prefs where user_id = '00000000-0000-0000-0049-0000000000a1'),
  'true'::jsonb, 'a non-boolean hide_game_tally is ignored');
select public.set_my_prefs('{"hide_game_tally":null}'::jsonb);
select is((select prefs ? 'hide_game_tally' from public.user_prefs where user_id = '00000000-0000-0000-0049-0000000000a1'),
  false, 'null removes it');
reset role;
insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key) values
  ('00000000-0000-0000-0049-0000000000a1', 'game', 'G', 'b', '{}'::jsonb, false, 'vn3');
select is((select count(*)::int from public.svc_claim_due_notifications(100) where collapse_key = 'vn3'), 0, 'games off holds a game push back');

-- grants
select ok(has_function_privilege('authenticated', 'public.set_my_prefs(jsonb)', 'execute'), 'signed-in users can save');
select ok(not has_function_privilege('anon', 'public.set_my_prefs(jsonb)', 'execute'), 'anon cannot');
select ok((select prosecdef from pg_proc where oid = 'public.set_my_prefs(jsonb)'::regprocedure), 'still security definer');
select ok((select proconfig @> array['search_path=""'] from pg_proc where oid = 'public.set_my_prefs(jsonb)'::regprocedure), 'search_path stays empty');

select * from finish();
rollback;
