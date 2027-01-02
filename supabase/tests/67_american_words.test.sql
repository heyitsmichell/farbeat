-- Migration 20270102000075_american_words.sql: American spelling in the words people read (QA-P2-387).
begin;
create extension if not exists pgtap with schema extensions;
select extensions.plan(14);

create temporary view words as
  select body s from public.game_questions union all select array_to_string(options, ' | ') from public.game_questions
  union all select body from public.game_prompts union all select word from public.game_words
  union all select title || ' ' || body from public.forfeit_cards union all select body from public.daily_prompts
  union all select title || ' ' || coalesce(description, '') from public.call_decks union all select body from public.call_cards
  union all select body from public.mission_catalog union all select title || ' ' || coalesce(description, '') from public.date_cards
  union all select title || ' ' || summary || ' ' || prep::text || ' ' || steps::text from public.date_kits where couple_id is null;
select extensions.is((select count(*)::int from words where s ~* '(colour|favour|cosy|jumper|\ymum\y|crisps|takeaway|cancelled|kilomet|licence|centre|neighbour)'), 0, 'no British spelling left in the built-in texts');
select extensions.is((select count(*)::int from words where s like '%''%'), 0, 'apostrophes are curly');

select extensions.is((select count(*)::int from public.game_questions), 30, 'still 30 questions');
select extensions.is((select count(*)::int from public.game_questions where cardinality(options) <> 4), 0, 'each with four answers');
select extensions.is((select options from public.game_questions where body = 'What is my favorite kind of silence?'),
  array['Both of us reading','A car ride at night','Waking up slowly','Walking, not talking'], 'question changed, answers in the same order');
select extensions.is((select options[3] from public.game_questions where body like 'What is the thing I would grab first%'), 'My favorite sweater', 'answer 3 is still answer 3');
select extensions.is((select body from public.game_prompts where id = 'hunt_09'), 'Your favorite mug', 'hunt prompt');
select extensions.is((select steps->1->>'title' from public.date_kits where slug = 'museum-night' and couple_id is null), 'Find a favorite', 'museum night step');
select extensions.is((select jsonb_array_length(steps) from public.date_kits where slug = 'museum-night' and couple_id is null), 6, 'with all its steps');
select extensions.is((select steps->1->>'body' from public.date_kits where slug = 'dream-trip' and couple_id is null), 'Two minutes for your favorite. Then swap.', 'dream trip step');

select extensions.ok(prosrc like '%'' canceled the call''%' and prosrc like '%status = ''cancelled''%', 'cancel_call: new words, same status')
  from pg_proc where oid = 'public.cancel_call(uuid)'::regprocedure;
select extensions.ok(prosrc like '%canceled your date night%' and prosrc like '%cancelled_at%', 'date_plan_cancel: new words, same column')
  from pg_proc where oid = 'public.date_plan_cancel(uuid)'::regprocedure;
select extensions.ok(not has_function_privilege('anon', 'public.cancel_call(uuid)', 'execute') and not has_function_privilege('anon', 'public.date_plan_cancel(uuid)', 'execute'), 'signed out people still can’t call them');
select extensions.ok(has_function_privilege('authenticated', 'public.cancel_call(uuid)', 'execute') and has_function_privilege('authenticated', 'public.date_plan_cancel(uuid)', 'execute'), 'signed in people still can');
select * from extensions.finish();
rollback;
