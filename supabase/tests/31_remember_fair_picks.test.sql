begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
create table tests.ctx (k text primary key, v text);
grant all on tests.ctx to public;

create function tests.setv(p_k text, p_v text) returns void language sql as $f$
  insert into tests.ctx values (p_k, p_v)
  on conflict (k) do update set v = excluded.v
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
create function tests.as_admin() returns void language plpgsql as $f$
begin
  execute 'reset role';
end $f$;
create function tests.mkuser(p_id uuid, p_name text) returns void language plpgsql as $f$
begin
  insert into auth.users (id, email) values (p_id, p_name || '@example.test');
  update public.profiles set display_name = p_name where id = p_id;
end $f$;
create function tests.start_cancel_remember(p_game_id uuid) returns void language plpgsql as $f$
begin
  perform public.start_game(p_game_id, 'remember', '{}'::jsonb);
  perform public.cancel_game(p_game_id);
end $f$;
create function tests.remember_item_month(p_category text, p_label text) returns text language sql stable as $f$
  select case p_category
    when 'song' then (
      select to_char(date_trunc('month', s.created_at at time zone c.anchor_timezone), 'Mon YYYY')
      from public.songs s where s.couple_id = c.id and s.title = p_label
    )
    when 'letter' then (
      select to_char(date_trunc('month', l.created_at at time zone c.anchor_timezone), 'Mon YYYY')
      from public.letters l where l.couple_id = c.id and l.title = p_label
    )
    when 'doodle' then (
      select to_char(date_trunc('month', d.created_at at time zone c.anchor_timezone), 'Mon YYYY')
      from public.doodles d where d.couple_id = c.id and d.caption = p_label
    )
  end
  from public.couples c
  where c.id = tests.v('couple')::uuid
$f$;

select plan(18);

select tests.mkuser('00000000-0000-0000-0000-00000000000a', 'remember_a');
select tests.mkuser('00000000-0000-0000-0000-00000000000b', 'remember_b');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('invite', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple', public.join_couple_by_code(tests.v('invite'))::text);

select tests.as_admin();
update public.couples set anchor_timezone = 'UTC' where id = tests.v('couple')::uuid;
select public.svc_apply_entitlement(
  '00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days',
  'couple_pro_monthly', 'app_store', 'normal', false
);

insert into public.songs (id, couple_id, sender_id, recipient_id, provider, url, title, created_at)
values
  ('c6100000-0000-0000-0000-000000000001', tests.v('couple')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'spotify', 'https://open.spotify.com/track/fair-a', 'Fair pick song A', date_trunc('month', now()) - interval '2 months'),
  ('c6100000-0000-0000-0000-000000000002', tests.v('couple')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'spotify', 'https://open.spotify.com/track/fair-b', 'Fair pick song B', date_trunc('month', now()) - interval '3 months'),
  ('c6100000-0000-0000-0000-000000000003', tests.v('couple')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'spotify', 'https://open.spotify.com/track/fair-c', 'Fair pick song C', date_trunc('month', now()) - interval '5 months');
insert into public.letters (id, couple_id, author_id, recipient_id, title, unlock_type, opened_at, created_at)
values
  ('c6200000-0000-0000-0000-000000000001', tests.v('couple')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'Fair pick letter A', 'feeling', now(), date_trunc('month', now()) - interval '2 months'),
  ('c6200000-0000-0000-0000-000000000002', tests.v('couple')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'Fair pick letter B', 'feeling', now(), date_trunc('month', now()) - interval '4 months'),
  ('c6200000-0000-0000-0000-000000000003', tests.v('couple')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'Fair pick letter C', 'feeling', now(), date_trunc('month', now()) - interval '5 months');
insert into public.doodles (id, couple_id, sender_id, recipient_id, kind, photo_path, caption, created_at)
values
  ('c6300000-0000-0000-0000-000000000001', tests.v('couple')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'photo', 'test/fair-a.jpg', 'Fair pick doodle A', date_trunc('month', now()) - interval '3 months'),
  ('c6300000-0000-0000-0000-000000000002', tests.v('couple')::uuid, '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', 'photo', 'test/fair-b.jpg', 'Fair pick doodle B', date_trunc('month', now()) - interval '4 months');

select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.start_cancel_remember(
  ('c7000000-0000-0000-0000-' || lpad(round_id::text, 12, '0'))::uuid
)
from generate_series(1, 12) as rounds(round_id)
order by round_id;

select tests.as_admin();
select is(
  (select count(*)::int from public.games
    where couple_id = tests.v('couple')::uuid
      and kind = 'remember' and status = 'cancelled'
      and id::text like 'c7000000-0000-0000-0000-%'),
  12,
  'twelve Remember games were started and cancelled'
);
select ok(
  (select count(distinct (s.data -> 'answers' ->> ((q.value ->> 'i')::int))::int) > 1
   from public.games g
   join private.game_secrets s on s.game_id = g.id
   cross join jsonb_array_elements(g.state -> 'questions') q
   where g.id::text like 'c7000000-0000-0000-0000-%'),
  'correct options appear at more than one index'
);
select ok(
  (select bool_and(
     jsonb_array_length(q.value -> 'options') =
       (select count(distinct option.value)::int
        from jsonb_array_elements(q.value -> 'options') as option(value))
   )
   from public.games g
   cross join jsonb_array_elements(g.state -> 'questions') q
   where g.id::text like 'c7000000-0000-0000-0000-%'),
  'every question has distinct options'
);
select ok(
  (select bool_and(coalesce(
     ((q.value -> 'options') -> ((s.data -> 'answers' ->> ((q.value ->> 'i')::int))::int)) #>> '{}'
       = tests.remember_item_month(q.value -> 'item' ->> 'category', q.value -> 'item' ->> 'label'),
     false
   ))
   from public.games g
   join private.game_secrets s on s.game_id = g.id
   cross join jsonb_array_elements(g.state -> 'questions') q
   where g.id::text like 'c7000000-0000-0000-0000-%'),
  'every private answer index selects its item month'
);
select ok(
  (select bool_and(coalesce(
     (select bool_and(
        to_date(option.value #>> '{}', 'Mon YYYY')
          <= date_trunc('month', now() at time zone c.anchor_timezone)::date
      )
      from jsonb_array_elements(q.value -> 'options') as option(value)),
     false
   ))
   from public.games g
   join public.couples c on c.id = g.couple_id
   cross join jsonb_array_elements(g.state -> 'questions') q
   where g.id::text like 'c7000000-0000-0000-0000-%'),
  'no answer option is in a future month'
);

select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv(
  'answer_game',
  public.start_game('c7100000-0000-0000-0000-000000000001', 'remember', '{}'::jsonb)::text
);
select public.game_move('c7100000-0000-0000-0000-000000000001', 'answer', '{"answers":[0,0,0,0,0]}'::jsonb);
select is(
  (select result is null from public.games where id = 'c7100000-0000-0000-0000-000000000001'),
  true,
  'result stays private after the first answer'
);
select is(
  (select state::text not like '%"picks"%' and state::text not like '%"submissions"%'
   from public.games where id = 'c7100000-0000-0000-0000-000000000001'),
  true,
  'public state exposes no submitted picks'
);

select tests.as_user('00000000-0000-0000-0000-00000000000b');
select public.game_move('c7100000-0000-0000-0000-000000000001', 'answer', '{"answers":[1,1,1,1,1]}'::jsonb);
select tests.as_admin();
select is(
  (select result -> 'picks' from public.games where id = 'c7100000-0000-0000-0000-000000000001'),
  jsonb_build_object(
    '00000000-0000-0000-0000-00000000000a', '[0,0,0,0,0]'::jsonb,
    '00000000-0000-0000-0000-00000000000b', '[1,1,1,1,1]'::jsonb
  ),
  'final result records both submitted answer arrays'
);
select is(
  (select result -> 'scores' from public.games g where id = 'c7100000-0000-0000-0000-000000000001'),
  (select jsonb_build_object(
     '00000000-0000-0000-0000-00000000000a',
       (select count(*)::int from generate_series(0, 4) as question(i)
        where (g.result -> 'correct' ->> question.i)::int = 0),
     '00000000-0000-0000-0000-00000000000b',
       (select count(*)::int from generate_series(0, 4) as question(i)
        where (g.result -> 'correct' ->> question.i)::int = 1)
   )
   from public.games g where g.id = 'c7100000-0000-0000-0000-000000000001'),
  'scores match the submitted answers'
);
select is(
  (select (g.result ->> 'both_right')::int
   from public.games g where g.id = 'c7100000-0000-0000-0000-000000000001'),
  (select count(*)::int
   from public.games g
   cross join generate_series(0, 4) as question(i)
   where g.id = 'c7100000-0000-0000-0000-000000000001'
     and (g.result -> 'correct' ->> question.i)::int = 0
     and (g.result -> 'correct' ->> question.i)::int = 1),
  'both_right matches questions both players answered correctly'
);

select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.start_game('c7100000-0000-0000-0000-000000000003', 'remember', '{}'::jsonb);
select throws_ok(
  $$select public.game_move('c7100000-0000-0000-0000-000000000003', null, '{"answers":[0,0,0,0,0]}')$$,
  'P0001', 'INVALID_MOVE', 'null Remember move kind is rejected'
);
select throws_ok(
  $$select public.game_move('c7100000-0000-0000-0000-000000000003', 'answer', '{"answers":[0,0,0,0,0],"x":1}')$$,
  'P0001', 'INVALID_MOVE', 'extra Remember payload keys are rejected'
);
select public.cancel_game('c7100000-0000-0000-0000-000000000003');
select throws_ok(
  $$select public.start_game('c7100000-0000-0000-0000-000000000004', 'remember', jsonb_build_object('x', repeat('a', 2000)))$$,
  'P0001', 'INVALID_ARGS', 'oversized Remember args are rejected'
);

-- Overlap case: A is right on questions 0 and 1, B on 0 and 2, so exactly one is shared.
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.start_game('c7100000-0000-0000-0000-000000000002', 'remember', '{}'::jsonb);
select tests.as_admin();
select tests.setv('ans_a', (select jsonb_agg(case when x.i in (0, 1) then x.c else (x.c + 1) % x.n end order by x.i)::text
   from (select q.i, (s.data -> 'answers' ->> q.i)::int c,
                jsonb_array_length(g.state -> 'questions' -> q.i -> 'options') n
         from public.games g
         join private.game_secrets s on s.game_id = g.id
         cross join generate_series(0, 4) as q(i)
         where g.id = 'c7100000-0000-0000-0000-000000000002') x));
select tests.setv('ans_b', (select jsonb_agg(case when x.i in (0, 2) then x.c else (x.c + 1) % x.n end order by x.i)::text
   from (select q.i, (s.data -> 'answers' ->> q.i)::int c,
                jsonb_array_length(g.state -> 'questions' -> q.i -> 'options') n
         from public.games g
         join private.game_secrets s on s.game_id = g.id
         cross join generate_series(0, 4) as q(i)
         where g.id = 'c7100000-0000-0000-0000-000000000002') x));
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.game_move('c7100000-0000-0000-0000-000000000002', 'answer', jsonb_build_object('answers', tests.v('ans_a')::jsonb));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select public.game_move('c7100000-0000-0000-0000-000000000002', 'answer', jsonb_build_object('answers', tests.v('ans_b')::jsonb));
select tests.as_admin();
select is(
  (select (result ->> 'both_right')::int from public.games where id = 'c7100000-0000-0000-0000-000000000002'),
  1,
  'both_right counts the one question both players got right'
);
select is(
  (select result -> 'scores' from public.games where id = 'c7100000-0000-0000-0000-000000000002'),
  jsonb_build_object('00000000-0000-0000-0000-00000000000a', 2, '00000000-0000-0000-0000-00000000000b', 2),
  'scores count each player''s right answers'
);
select is(
  (select result -> 'correct' from public.games where id = 'c7100000-0000-0000-0000-000000000002'),
  (select data -> 'answers' from private.game_secrets where game_id = 'c7100000-0000-0000-0000-000000000002'),
  'revealed answers match the stored private answers'
);

select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.unpair_couple();
select is(
  (select result -> 'picks' from public.get_games(100) where id = 'c7100000-0000-0000-0000-000000000002'),
  jsonb_build_object('00000000-0000-0000-0000-00000000000a', tests.v('ans_a')::jsonb),
  'archived get_games keeps only the caller''s Remember picks'
);

select is(
  (select count(*)::int from public.games where id = 'c7100000-0000-0000-0000-000000000002'),
  0,
  'archived reader cannot select the Remember row directly (picks only via get_games)'
);

select * from finish();
rollback;
