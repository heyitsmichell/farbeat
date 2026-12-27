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
create function tests.city(p_id int, p_label text, p_lat numeric, p_lon numeric) returns jsonb language sql as $f$
  select jsonb_build_object('id', p_id, 'label', p_label, 'region', 'Somewhere', 'lat', p_lat, 'lon', p_lon) $f$;
create function tests.world() returns jsonb language sql as $f$ select public.get_our_world() $f$;
create function tests.pins() returns int language sql as $f$ select jsonb_array_length(public.get_our_world() -> 'places') $f$;
create function tests.pin(p_id text) returns jsonb language sql as $f$
  select e from jsonb_array_elements(public.get_our_world() -> 'places') e where e ->> 'id' = p_id $f$;
select no_plan();

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c','d','e']) c;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select tests.setv('couple2', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
update public.app_config set map_enabled = false, free_photo_memories = 0;

-- ================================================ off
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((public.get_map_state()->>'enabled')::boolean, false, 'off for everyone at first');
select is((public.get_map_state()->>'photo_limit')::int, 0, 'photo memories stay Pro while the limit is 0');
select throws_ok($t$select public.get_our_world()$t$, 'P0001', 'MAP_OFF', 'reading is refused while off');
select throws_ok($t$select public.save_place('a0000000-0000-0000-0000-000000000001', tests.city(1,'Rome',41.89,12.48), 'been', null, null)$t$, 'P0001', 'MAP_OFF', 'writing too');
select tests.as_admin();
insert into private.map_testers values (tests.v('couple1')::uuid);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((public.get_map_state()->>'enabled')::boolean, true, 'on for a test couple');
select is((public.get_map_state()->>'photo_limit')::int, 50, 'with 50 free photo memories');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($t$select public.get_our_world()$t$, 'P0001', 'MAP_OFF', 'still off for another couple');
select tests.as_admin();
insert into private.map_testers values (tests.v('couple2')::uuid);

-- ================================================ no way around the calls
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($t$select * from public.places$t$, '42501', null, 'places cannot be read directly');
select throws_ok($t$select * from public.home_cities$t$, '42501', null, 'nor homes');
select throws_ok($t$insert into public.places (id, couple_id, city_id, label, lat, lon, kind) values (gen_random_uuid(), tests.v('couple1')::uuid, 1, 'x', 1, 1, 'been')$t$, '42501', null, 'nor written');
select throws_ok($t$select private.clean_places()$t$, '42501', null, 'the clean-up is private');
select tests.as_admin();
select is((select count(*)::int from unnest(array['get_map_state()','get_our_world()','set_home_city(jsonb)','set_home_options(boolean,boolean)',
  'save_place(uuid,jsonb,text,date,text)','edit_place(uuid,text,date,text)','remove_place(uuid,boolean)','restore_place(uuid)',
  'set_visit_city(uuid,jsonb)','set_memory_place(uuid,jsonb)']) f where has_function_privilege('anon', 'public.' || f, 'execute')), 0, 'anon can call none of them');

-- ================================================ homes
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(tests.world()->'mine', 'null'::jsonb, 'nobody has a city at first');
select throws_ok($t$select public.set_home_options(true, null)$t$, 'P0001', 'NOT_FOUND', 'no options without a city');
select lives_ok($t$select public.set_home_city(tests.city(1880252,'Singapore',1.28967,103.85007))$t$, 'A picks a city');
select is((tests.world()->'mine'->>'lat')||' '||(tests.world()->'mine'->>'lon'), '1.3 103.9', 'kept to a tenth of a degree');
select is((tests.world()->'mine'->>'weather')::boolean, false, 'weather is not switched on by it');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(tests.world()->'theirs'->>'label', 'Singapore', 'B sees the city');
select is((tests.world()->'theirs'->>'lat')||' '||(tests.world()->'theirs'->>'lon'), '1.3 103.9', 'never more precise than a tenth');
select ok(not (tests.world()->'theirs' ? 'hidden') and not (tests.world()->'theirs' ? 'weather'), 'without its settings');
select is(tests.world()->'mine', 'null'::jsonb, 'and B still has none');
select throws_ok($t$select public.set_home_city('{"id":1,"label":"x","lat":91,"lon":0}')$t$, 'P0001', 'INVALID_ARGS', 'a latitude off the world is refused');
select throws_ok($t$select public.set_home_city('{"id":1.5,"label":"x","lat":1,"lon":0}')$t$, 'P0001', 'INVALID_ARGS', 'half an id too');
select throws_ok($t$select public.set_home_city('{"id":1e30,"label":"x","lat":1,"lon":0}')$t$, 'P0001', 'INVALID_ARGS', 'and a huge one');
select throws_ok($t$select public.set_home_city('{"id":1,"label":"  ","lat":1,"lon":0}')$t$, 'P0001', 'INVALID_ARGS', 'and no name');
select throws_ok($t$select public.set_home_city('{"id":1,"label":"x","lat":"1","lon":0}')$t$, 'P0001', 'INVALID_ARGS', 'and text for a number');
select throws_ok($t$select public.set_home_city(null)$t$, 'P0001', 'INVALID_ARGS', 'and nothing at all');
-- weather
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($t$select public.set_home_options(null, true)$t$, 'A shares weather');
select is((select weather_lat::text||' '||weather_lon::text from public.profiles where id='00000000-0000-0000-0000-00000000000a'), '1.3 103.9', 'from the same rounded city');
select tests.as_admin();
insert into public.user_weather (user_id, condition, temp_c) values ('00000000-0000-0000-0000-00000000000a', 'clear', 31);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($t$select public.set_home_city(tests.city(3169070,'Rome',41.89193,12.51133))$t$, 'A moves');
select is((select weather_lat::text||' '||weather_lon::text from public.profiles where id='00000000-0000-0000-0000-00000000000a'), '41.9 12.5', 'weather moves along');
select is((select count(*)::int from public.user_weather where user_id='00000000-0000-0000-0000-00000000000a'), 0, 'the old city''s weather is gone');
-- hidden
select lives_ok($t$select public.set_home_options(true, null)$t$, 'A hides the city');
select is((tests.world()->'mine'->>'hidden')::boolean, true, 'A still sees their own');
select throws_ok($t$select public.set_home_options(null, true)$t$, 'P0001', 'INVALID_ARGS', 'no weather from a hidden city');
select lives_ok($t$select public.set_home_city(tests.city(1880252,'Singapore',1.28967,103.85007))$t$, 'A changes it while hidden');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(tests.world()->'theirs', 'null'::jsonb, 'for B it looks as if there never was one, also after the change');
select is((select weather_lat from public.profiles where id='00000000-0000-0000-0000-00000000000a'), null, 'and the weather position is gone too');
select lives_ok($t$select public.set_home_city(tests.city(2267057,'Lisbon',38.71667,-9.13333))$t$, 'B picks a city');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($t$select public.set_home_options(false, null)$t$, 'A shows it again');
select is((tests.world()->'theirs'->>'label'), 'Lisbon', 'A sees B''s city');

-- ================================================ places (Free, no limit on kinds)
select lives_ok($t$select public.save_place('a0000000-0000-0000-0000-000000000001', tests.city(3169070,'Rome',41.89193,12.51133), 'been', '2026-05-17', E'  Gelato\nand rain  ')$t$, 'a Free couple adds a place');
select lives_ok($t$select public.save_place('a0000000-0000-0000-0000-000000000001', tests.city(3169070,'Rome',41.89193,12.51133), 'been', '2026-05-17', 'again')$t$, 'sending it again');
select is(tests.pins(), 1, 'changes nothing');
select is(tests.pin('a0000000-0000-0000-0000-000000000001')->>'month', '2026-05-01', 'only the month is kept');
select is(tests.pin('a0000000-0000-0000-0000-000000000001')->>'note', E'Gelato\nand rain', 'the note is trimmed');
select is(tests.pin('a0000000-0000-0000-0000-000000000001')->>'lat', '41.89', 'a place is a city centre, two decimals');
select throws_ok($t$select public.save_place('a0000000-0000-0000-0000-000000000009', tests.city(1,'X',1,1), 'been', (now() + interval '40 days')::date, null)$t$, 'P0001', 'INVALID_DATE', 'not in the future');
select throws_ok($t$select public.save_place('a0000000-0000-0000-0000-000000000009', tests.city(1,'X',1,1), 'someday', '2026-01-01', null)$t$, 'P0001', 'INVALID_ARGS', 'someday has no month');
select throws_ok($t$select public.save_place('a0000000-0000-0000-0000-000000000009', tests.city(1,'X',1,1), 'maybe', null, null)$t$, 'P0001', 'INVALID_ARGS', 'only two kinds');
select throws_ok($t$select public.save_place('a0000000-0000-0000-0000-000000000009', tests.city(1,'X',1,1), 'been', null, repeat('x', 201))$t$, 'P0001', 'INVALID_ARGS', 'a long note is refused');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(tests.pin('a0000000-0000-0000-0000-000000000001')->>'created_by', '00000000-0000-0000-0000-00000000000a', 'B sees it and who added it');
select throws_ok($t$select public.save_place('a0000000-0000-0000-0000-000000000001', tests.city(1,'X',1,1), 'been', null, null)$t$, 'P0001', 'ID_CONFLICT', 'B cannot reuse its id');
select lives_ok($t$select public.save_place('b0000000-0000-0000-0000-000000000001', tests.city(360630,'Cairo',30.06263,31.24967), 'someday', null, 'Pyramids')$t$, 'B adds a someday');
select lives_ok($t$select public.save_place('b0000000-0000-0000-0000-000000000002', tests.city(3169070,'Rome',41.89193,12.51133), 'been', '2026-10-01', null)$t$, 'and another time in Rome');
select lives_ok($t$select public.edit_place('a0000000-0000-0000-0000-000000000001', 'been', '2026-04-01', 'Edited by B')$t$, 'B edits A''s place');
select lives_ok($t$select public.edit_place('b0000000-0000-0000-0000-000000000001', 'been', '2026-06-01', 'We went')$t$, 'a someday becomes been');
select is(tests.pin('b0000000-0000-0000-0000-000000000001')->>'month', '2026-06-01', 'with its month');
select lives_ok($t$select public.edit_place('b0000000-0000-0000-0000-000000000001', 'someday', '2026-06-01', 'Not yet')$t$, 'and back');
select is(tests.pin('b0000000-0000-0000-0000-000000000001')->'month', 'null'::jsonb, 'without one');

-- another couple
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is(tests.pins(), 0, 'another couple sees none of it');
select throws_ok($t$select public.edit_place('a0000000-0000-0000-0000-000000000001', 'been', null, null)$t$, 'P0001', 'NOT_FOUND', 'cannot edit it');
select throws_ok($t$select public.remove_place('a0000000-0000-0000-0000-000000000001', true)$t$, 'P0001', 'NOT_FOUND', 'cannot take it off');
select throws_ok($t$select public.restore_place('a0000000-0000-0000-0000-000000000001')$t$, 'P0001', 'NOT_FOUND', 'cannot bring it back');
select throws_ok($t$select public.save_place('a0000000-0000-0000-0000-000000000001', tests.city(1,'X',1,1), 'been', null, null)$t$, 'P0001', 'ID_CONFLICT', 'nor take over its id');

-- take off and undo
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($t$select public.remove_place('b0000000-0000-0000-0000-000000000002', false)$t$, 'one wrong time goes');
select is(tests.pins(), 2, 'the rest stays');
select lives_ok($t$select public.restore_place('b0000000-0000-0000-0000-000000000002')$t$, 'and comes back');
select lives_ok($t$select public.remove_place('a0000000-0000-0000-0000-000000000001', true)$t$, 'Rome comes off the map');
select is(tests.pins(), 1, 'every time in it');
select lives_ok($t$select public.remove_place('a0000000-0000-0000-0000-000000000001', true)$t$, 'twice is fine');
select throws_ok($t$select public.edit_place('a0000000-0000-0000-0000-000000000001', 'been', null, null)$t$, 'P0001', 'NOT_FOUND', 'it cannot be edited while off');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($t$select public.restore_place('a0000000-0000-0000-0000-000000000001')$t$, 'Undo');
select is(tests.pins(), 3, 'brings both times back');
select is(tests.pin('b0000000-0000-0000-0000-000000000002')->>'created_by', '00000000-0000-0000-0000-00000000000b', 'still by who added them');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where payload::text ilike '%rome%' or body ilike '%rome%' or kind like '%place%'), 0, 'nothing here sends a notification');

-- ================================================ visits
insert into public.visits (id, couple_id, arrive_at, leave_at, place_label, place_tz, status, title, travel_note) values
  ('c0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '2026-01-31T20:00Z', '2026-02-08T10:00Z', 'Dubai', 'Asia/Dubai', 'done', 'Secret title', 'Seat 4A'),
  ('c0000000-0000-0000-0000-000000000002', tests.v('couple1')::uuid, '2026-07-01T10:00Z', '2026-07-08T10:00Z', 'Porto', 'Europe/Lisbon', 'done', null, null),
  ('c0000000-0000-0000-0000-000000000003', tests.v('couple1')::uuid, now() + interval '10 days', now() + interval '20 days', 'Lisbon', 'Europe/Lisbon', 'booked', null, null),
  ('c0000000-0000-0000-0000-000000000004', tests.v('couple1')::uuid, '2026-03-01T10:00Z', '2026-03-08T10:00Z', 'Oslo', 'Europe/Oslo', 'cancelled', null, null);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(jsonb_array_length(tests.world()->'visits_without_city'), 2, 'a Free couple gets every past visit');
select is(tests.world()->'visits_without_city'->1, '{"id":"c0000000-0000-0000-0000-000000000001","place":"Dubai","month":"2026-02-01"}'::jsonb, 'city and month where it was, nothing else');
select lives_ok($t$select public.set_visit_city('c0000000-0000-0000-0000-000000000001', tests.city(292223,'Dubai',25.07725,55.30927))$t$, 'its city is added');
select is(tests.pins(), 4, 'it joins the map');
select is((select e->>'month' from jsonb_array_elements(tests.world()->'places') e where e->>'visit_id' = 'c0000000-0000-0000-0000-000000000001'), '2026-02-01', 'in the visit''s month');
select tests.setv('dubai', (select e->>'id' from jsonb_array_elements(tests.world()->'places') e where e->>'visit_id' = 'c0000000-0000-0000-0000-000000000001'));
select throws_ok($t$select public.edit_place(tests.v('dubai')::uuid, 'someday', null, null)$t$, 'P0001', 'INVALID_ARGS', 'a visit was not a someday');
select lives_ok($t$select public.edit_place(tests.v('dubai')::uuid, 'been', '2020-01-01', 'Hot')$t$, 'its note can change');
select is(tests.pin(tests.v('dubai'))->>'month', '2026-02-01', 'its month cannot');
select lives_ok($t$select public.set_visit_city('c0000000-0000-0000-0000-000000000003', tests.city(2267057,'Lisbon',38.71667,-9.13333))$t$, 'the next visit gets a city');
select is(tests.pins(), 4, 'which is not "been" yet');
select is((tests.world()->'trip'->>'under_way')::boolean, false, 'it is not under way');
select is(tests.world()->'trip'->>'label', 'Lisbon', 'but the planner knows its city');
select throws_ok($t$select public.remove_place((tests.world()->'trip'->>'place_id')::uuid, true)$t$, 'P0001', 'NOT_FOUND', 'a coming visit cannot be taken off a map it is not on');
select throws_ok($t$select public.set_visit_city('c0000000-0000-0000-0000-000000000004', tests.city(1,'X',1,1))$t$, 'P0001', 'NOT_FOUND', 'a cancelled visit has no city');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($t$select public.set_visit_city('c0000000-0000-0000-0000-000000000001', tests.city(1,'X',1,1))$t$, 'P0001', 'NOT_FOUND', 'nor can another couple set one');
select tests.as_admin();
update public.visits set arrive_at = now() - interval '2 days' where id = 'c0000000-0000-0000-0000-000000000003';
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((tests.world()->'trip'->>'under_way')::boolean, true, 'together now');
select is(tests.pins(), 4, 'not counted before it is over');
select tests.as_admin();
update public.visits set leave_at = now() - interval '1 hour' where id = 'c0000000-0000-0000-0000-000000000003';
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(tests.pins(), 5, 'counted once it is over, before the clean-up job runs');
select is(tests.world()->'trip', 'null'::jsonb, 'and no longer under way');
select tests.as_admin();
update public.visits set place_label = 'Lisbon, by the river' where id = 'c0000000-0000-0000-0000-000000000003';
select is((select count(*)::int from public.places where visit_id = 'c0000000-0000-0000-0000-000000000003'), 1, 'a place that still names the city keeps it');
update public.visits set place_label = 'Madrid' where id = 'c0000000-0000-0000-0000-000000000003';
select is((select count(*)::int from public.places where visit_id = 'c0000000-0000-0000-0000-000000000003'), 0, 'another place drops it');

-- ================================================ memories
insert into public.memories (id, couple_id, user_id, kind, storage_path, milestone_date) values
  ('d0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'photo', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/1.jpg', '2026-02-05'),
  ('d0000000-0000-0000-0000-000000000002', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'photo', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/2.jpg', '2026-04-20'),
  ('d0000000-0000-0000-0000-000000000003', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'photo', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/3.jpg', '2025-12-24'),
  ('d0000000-0000-0000-0000-000000000004', tests.v('couple2')::uuid, '00000000-0000-0000-0000-00000000000c', 'photo', tests.v('couple2') || '/00000000-0000-0000-0000-00000000000c/4.jpg', '2025-12-24');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($t$select public.set_memory_place('d0000000-0000-0000-0000-000000000001', tests.city(292223,'Dubai',25.07725,55.30927))$t$, 'P0001', 'MEMORY_NOT_FOUND', 'only the author places a memory');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($t$select public.set_memory_place('d0000000-0000-0000-0000-000000000001', tests.city(292223,'Dubai',25.07725,55.30927))$t$, 'a memory from a visit');
select is((select place_id::text from public.memories where id='d0000000-0000-0000-0000-000000000001'), tests.v('dubai'), 'joins that visit');
select lives_ok($t$select public.set_memory_place('d0000000-0000-0000-0000-000000000002', tests.city(3169070,'Rome',41.89193,12.51133))$t$, 'one from a month already there');
select is((select place_id::text from public.memories where id='d0000000-0000-0000-0000-000000000002'), 'a0000000-0000-0000-0000-000000000001', 'joins that time');
select tests.setv('n', tests.pins()::text);
select lives_ok($t$select public.set_memory_place('d0000000-0000-0000-0000-000000000003', tests.city(3143244,'Oslo',59.91273,10.74609))$t$, 'one from somewhere new');
select is(tests.pins(), tests.v('n')::int + 1, 'adds the place');
select lives_ok($t$select public.set_memory_place('d0000000-0000-0000-0000-000000000003', null)$t$, 'and can leave it');
select is(tests.pins(), tests.v('n')::int + 1, 'the place stays');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select tests.as_admin(); -- 0067: the app cannot write memories directly
select throws_ok($t$update public.memories set place_id = 'a0000000-0000-0000-0000-000000000001' where id = 'd0000000-0000-0000-0000-000000000004'$t$, '23503', null, 'a direct write cannot point at another couple''s place');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($t$select public.remove_place('a0000000-0000-0000-0000-000000000001', true)$t$, 'a place with a memory comes off');
select tests.as_admin();
select is(private.clean_places(), 0, 'kept for a day');
update public.places set removed_at = now() - interval '25 hours' where removed_at is not null;
select is(private.clean_places(), 2, 'then really deleted');
select is((select count(*)::int from public.memories where id='d0000000-0000-0000-0000-000000000002' and place_id is null), 1, 'the memory stays');

-- ================================================ free photo memories
update public.app_config set free_photo_memories = 5;
delete from private.map_testers where couple_id = tests.v('couple2')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((public.get_map_state()->>'photos_used')::int || '/' || (public.get_map_state()->>'photo_limit')::int, '1/5', 'the count of a Free couple');
select lives_ok($t$insert into storage.objects (bucket_id, name) values ('memories', tests.v('couple2') || '/00000000-0000-0000-0000-00000000000c/5.jpg')$t$, 'a Free couple under the limit may upload');
select throws_ok($t$insert into storage.objects (bucket_id, name) values ('memories', tests.v('couple2') || '/00000000-0000-0000-0000-00000000000d/5.jpg')$t$, '42501', null, 'not into the partner''s folder');
select lives_ok($t$select public.add_memory('e0000000-0000-0000-0000-000000000001', tests.v('couple2') || '/00000000-0000-0000-0000-00000000000c/5.jpg', null, null)$t$, 'second');
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select lives_ok(format('select public.add_memory(%L, tests.v(''couple2'') || %L, null, null)', 'e0000000-0000-0000-0000-00000000000' || n, '/00000000-0000-0000-0000-00000000000d/' || n || '.jpg'), 'both share it: ' || (n + 1)) from generate_series(2, 4) n;
select throws_ok($t$select public.add_memory('e0000000-0000-0000-0000-000000000005', tests.v('couple2') || '/00000000-0000-0000-0000-00000000000d/5.jpg', null, null)$t$, 'P0001', 'PRO_REQUIRED', 'the sixth needs Pro');
select throws_ok($t$insert into storage.objects (bucket_id, name) values ('memories', tests.v('couple2') || '/00000000-0000-0000-0000-00000000000d/6.jpg')$t$, '42501', null, 'and cannot be uploaded');
select lives_ok($t$select public.add_memory('e0000000-0000-0000-0000-000000000004', tests.v('couple2') || '/00000000-0000-0000-0000-00000000000d/4.jpg', null, null)$t$, 'a repeat of the last one is fine');
select tests.as_admin(); -- 0067: the app cannot write memories directly
select lives_ok($t$update public.memories set kind = 'milestone' where id = 'e0000000-0000-0000-0000-000000000004'$t$, 'calling a photo something else');
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select is((public.get_map_state()->>'photos_used')::int, 5, 'does not free a place');
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000c', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select is(public.get_map_state()->'photo_limit', 'null'::jsonb, 'Pro has no limit');
select lives_ok($t$select public.add_memory('e0000000-0000-0000-0000-000000000005', tests.v('couple2') || '/00000000-0000-0000-0000-00000000000d/5.jpg', null, null)$t$, 'and adds the sixth');

-- ================================================ limits
select tests.as_admin();
update private.visit_write_counts set n = 1000 where user_id = '00000000-0000-0000-0000-00000000000b';
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($t$select public.save_place('b0000000-0000-0000-0000-000000000009', tests.city(1,'X',1,1), 'been', null, null)$t$, 'P0001', 'RATE_LIMITED', '1,000 changes a day');
select tests.as_admin();
insert into public.places (id, couple_id, created_by, city_id, label, lat, lon, kind)
  select gen_random_uuid(), tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 5, 'Many', 1, 1, 'been' from generate_series(1, 2000);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($t$select public.save_place('a0000000-0000-0000-0000-000000000009', tests.city(1,'X',1,1), 'been', null, null)$t$, 'P0001', 'LIST_FULL', 'the safety stop');
select tests.as_admin();
delete from public.places where label = 'Many';

-- ================================================ endings
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select throws_ok($t$select public.get_our_world()$t$, 'P0001', 'NOT_PAIRED', 'without a partner there is no map');
select throws_ok($t$select public.get_map_state()$t$, 'P0001', 'NOT_PAIRED', 'nor its state');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($t$select public.set_home_options(null, true)$t$, 'A shares weather again');
select tests.as_admin();
update private.visit_write_counts set n = 1;
select private.unpair_user('00000000-0000-0000-0000-00000000000b');
select is((select weather_lat from public.profiles where id='00000000-0000-0000-0000-00000000000a'), null, 'unpairing stops the weather');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($t$select public.get_our_world()$t$, 'P0001', 'NOT_PAIRED', 'homes and places close for the one who stays');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($t$select public.get_our_world()$t$, 'P0001', 'NOT_PAIRED', 'and for the one who left');
select throws_ok($t$select public.restore_place('a0000000-0000-0000-0000-000000000001')$t$, 'P0001', 'NOT_PAIRED', 'no writing either');
select throws_ok($t$select * from public.places$t$, '42501', null, 'nor reading around it');
select ok((select count(*) > 0 from public.memories where couple_id = tests.v('couple1')::uuid), 'shared memories follow their own 30 days');
-- a new partner starts from nothing
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select tests.setv('couple3', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
insert into private.map_testers values (tests.v('couple3')::uuid);
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select is(tests.world()->'theirs', 'null'::jsonb, 'a new partner does not inherit the city');
select is(tests.pins(), 0, 'nor the old places');
-- export and account deletion
select tests.as_admin();
set local role service_role;
select ok((select count(*) > 0 from public.places where created_by = '00000000-0000-0000-0000-00000000000a'), 'A''s own places can still be exported');
reset role;
select ok(public.svc_delete_user_content('00000000-0000-0000-0000-00000000000a') is not null, 'deleting the account');
select is((select count(*)::int from public.places where created_by = '00000000-0000-0000-0000-00000000000a')
        + (select count(*)::int from public.home_cities where user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'removes their places and city');
select ok((select count(*) > 0 from public.places where created_by = '00000000-0000-0000-0000-00000000000b'), 'and leaves the other person''s');
select * from finish();
rollback;
