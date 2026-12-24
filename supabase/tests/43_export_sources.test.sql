-- export-data reads these tables as service_role: each needs its filter, sort and tie-break columns.
-- supabase/functions/tests/export-data.test.ts compares this list with SOURCES, one row per line.
begin;
create extension if not exists pgtap with schema extensions;
create temporary table src (tbl text, col text, sort text[], only_col text);
grant select on src to service_role;
insert into src values
  ('profiles','id','{id}',''),
  ('user_prefs','user_id','{user_id}',''),
  ('vibe_checkins','user_id','{created_at,id}',''),
  ('taps','sender_id','{created_at,id}',''),
  ('heartbeats','sender_id','{created_at,id}',''),
  ('touches','sender_id','{created_at,id}',''),
  ('touch_patterns','created_by','{created_at,id}',''),
  ('hand_holds','user_id','{created_at,id}',''),
  ('tuck_ins','sender_id','{created_at,id}',''),
  ('letters','author_id','{created_at,id}',''),
  ('memories','user_id','{created_at,id}',''),
  ('doodles','sender_id','{created_at,id}',''),
  ('songs','sender_id','{created_at,id}',''),
  ('games','created_by','{created_at,id}',''),
  ('game_moves','user_id','{created_at,id}',''),
  ('focus_sessions','user_id','{started_at,id}',''),
  ('morning_voices','sender_id','{created_at,id}',''),
  ('videos','sender_id','{created_at,id}',''),
  ('prompt_responses','user_id','{created_at,id}',''),
  ('visits','created_by','{created_at,id}',''),
  ('visit_items','created_by','{created_at,id}',''),
  ('visit_funds','created_by','{created_at,id}',''),
  ('visit_fund_entries','user_id','{created_at,id}',''),
  ('date_kit_likes','user_id','{updated_at,kit_id,couple_id}',''),
  ('date_kits','created_by','{created_at,id}',''),
  ('vault_items','created_by','{created_at,id}','kind'),
  ('places','created_by','{created_at,id}',''),
  ('home_cities','user_id','{updated_at,couple_id}',''),
  ('couple_members','user_id','{joined_at,couple_id}',''),
  ('date_sessions','couple_id','{created_at,id}','');

select no_plan();

select has_column('public', s.tbl::name, c::name, s.tbl || '.' || c)
  from src s, unnest(array[s.col] || s.sort || nullif(s.only_col, '')) c where c is not null;
select ok(has_table_privilege('service_role', 'public.' || tbl, 'select'), 'service_role selects ' || tbl) from src;

-- the query page() builds, run as service_role
set local role service_role;
select lives_ok(format('select * from public.%I where %I = %L %s order by %s limit 250',
    tbl, col, '00000000-0000-0000-0000-000000000000',
    case when only_col <> '' then format('and %I = %L', only_col, 'bucket') else '' end,
    (select string_agg(quote_ident(c), ', ' order by n) from unnest(sort) with ordinality u(c, n))),
  'page query: ' || tbl) from src;
-- letter bodies are read by id list, not through page()
select lives_ok($$select * from public.letter_bodies where letter_id in ('00000000-0000-0000-0000-000000000000')$$, 'letter_bodies query');
reset role;

select * from finish();
rollback;
