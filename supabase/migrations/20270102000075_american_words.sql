-- American spelling in the words people read (QA-P2-387), to match "color" in the app.
-- Only the shown text changes: ids, kinds, statuses ('cancelled') and column names stay. Games that were already played
-- keep their own copy of the question (game_rounds.question, options; date_sessions.steps), so old answers stay as they were.
-- Safe to run twice. Five texts also get the app's curly apostrophe.

update public.game_questions q set body = v.body, options = v.options from (values
  ('If I had a free Saturday in your city, where would I go first?', 'If I had a free Saturday in your city, where would I go first?',
    array['A bakery you swear by','The long way along the water','A bookshop with a cat','Your favorite corner of a park']),
  ('What is my go-to comfort show energy?', 'What is my go-to comfort show energy?',
    array['A cozy baking competition','A show I have seen five times','True crime with snacks','Something animated and gentle']),
  ('Which season do I secretly love most?', 'Which season do I secretly love most?',
    array['The first warm week of spring','Long gold summer evenings','Crunchy autumn walks','Dark cozy winter nights']),
  ('What is the thing I would grab first leaving a burning house, after people and pets?', 'What is the thing I would grab first leaving a burning house, after people and pets?',
    array['My phone','An old photo or letter','My favorite sweater','My laptop']),
  ('What would I want for my next birthday dinner?', 'What would I want for my next birthday dinner?',
    array['A tiny place, just us','A big loud table of friends','You cooking something simple','Takeout on the sofa']),
  ('Which snack would I pick for a long train ride?', 'Which snack would I pick for a long train ride?',
    array['Salty chips','Something chocolate','Fruit I will not finish','A sandwich I made too early']),
  ('What is my favourite kind of silence?', 'What is my favorite kind of silence?',
    array['Both of us reading','A car ride at night','Waking up slowly','Walking, not talking']),
  ('What song would I put on to cheer us up?', 'What song would I put on to cheer us up?',
    array['An old favorite from school','Something upbeat and cheesy','A soft acoustic one','A song from our first month']),
  ('What would I say is my biggest small fear?', 'What would I say is my biggest small fear?',
    array['Missing a train by a minute','Forgetting someone’s name','Phone at one percent','Being late to something important']),
  ('What would I cook if I wanted to impress you?', 'What would I cook if I wanted to impress you?',
    array['Pasta, done properly','A big breakfast','Something spicy and ambitious','Whatever my mom makes']),
  ('What is my honest favourite part of a trip?', 'What is my honest favorite part of a trip?',
    array['The planning beforehand','The food','The wandering with no plan','Coming home and telling everyone'])
) v(was, body, options) where q.body = v.was;

update public.game_prompts set body = 'Your favorite mug' where id = 'hunt_09';
update public.game_prompts set body = 'Something you’d give me' where id = 'hunt_19';

-- The built-in dates only (couple_id is null): a couple's own dates are their own words.
update public.date_kits set steps = replace(steps::text, 'favourite', 'favorite')::jsonb
 where couple_id is null and slug in ('museum-night', 'dream-trip') and steps::text like '%favourite%';

update public.mission_catalog set body = replace(body, '{partner}''s', '{partner}’s') where body like '%{partner}''s%';

-- Two notifications. The functions are the live ones with one word changed.
create or replace function public.cancel_call(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; c public.call_proposals; v_name text;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  select * into c from public.call_proposals where id = p_id and couple_id = v_couple for update;
  if not found then perform private.err('CALL_NOT_FOUND'); end if;
  if c.proposer_id <> uid then perform private.err('NOT_PROPOSER'); end if;
  if c.status = 'cancelled' then return; end if;
  if c.status not in ('pending','accepted') then perform private.err('NOT_PENDING'); end if;
  update public.call_proposals set status = 'cancelled', responded_at = now() where id = p_id;
  perform private.broadcast(v_couple, 'call_proposal', jsonb_build_object(
    'id', p_id, 'proposer_id', uid, 'at', c."at", 'note', c.note, 'status', 'cancelled'));
  if c.status = 'accepted' then
    v_name := private.display_name_of(uid);
    perform private.notify_user(v_to, 'call_proposal', v_name, v_name || ' canceled the call',
      jsonb_build_object('couple_id', v_couple, 'proposer_id', uid, 'call_id', p_id, 'status', 'cancelled'),
      'call_proposal');
  end if;
end $$;

create or replace function public.date_plan_cancel(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; s public.date_sessions;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  perform private.date_sweep(v_couple);
  select * into s from public.date_sessions where id = p_id and couple_id = v_couple for update;
  if not found or s.started_at is not null then perform private.err('NOT_FOUND'); end if;
  if s.cancelled_at is null then
    update public.date_sessions set cancelled_at = now() where id = p_id;
    perform private.date_notify_planned(v_partner, uid, v_couple, p_id, 'canceled your date night');
    perform private.date_changed(v_couple, jsonb_build_object('date_id', p_id));
  end if;
  return '{}'::jsonb;
end $$;
