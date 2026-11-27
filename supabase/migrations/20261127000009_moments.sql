-- Phase 4b "Moments": Touch Language (named touch patterns), plane cargo (never-decaying collectibles),
-- async one-turn "Guess my answer" games. No streaks, no loss/decay, no paid repairs (ADR-013).
-- All client writes go through SECURITY DEFINER RPCs; tables are SELECT-only for clients.

-- ---------------------------------------------------------------- outbox kinds
alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('vibe','vibe_urgent','prompt_answered','date_match','memory_added','digest',
                  'entitlement_refresh','visit_live_activity',
                  'tap','heartbeat','tuck_in','letter_sent','letter_opened','weather_updated',
                  'hug','touch','game_round'));

-- ================================================================ TOUCH LANGUAGE
create or replace function private.valid_touch_pattern(p jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare e jsonb; v_on numeric; v_off numeric; v_total numeric := 0;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return false; end if;
  if jsonb_array_length(p) not between 1 and 12 then return false; end if;
  for e in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(e) <> 'object'
       or jsonb_typeof(e -> 'on_ms') is distinct from 'number'
       or jsonb_typeof(e -> 'off_ms') is distinct from 'number' then
      return false;
    end if;
    v_on := (e ->> 'on_ms')::numeric;
    v_off := (e ->> 'off_ms')::numeric;
    if v_on not between 30 and 1200 or v_off not between 30 and 1200 then return false; end if;
    v_total := v_total + v_on + v_off;
  end loop;
  return v_total <= 6000;
end $$;

create table public.touch_patterns (
  id         uuid primary key,                 -- client-generated (idempotent upsert)
  couple_id  uuid not null references public.couples (id) on delete cascade,
  created_by uuid not null references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 24),
  color      text not null check (color in ('blush','butter','lavender','sky','mint','rose')),
  pattern    jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index touch_patterns_couple_idx on public.touch_patterns (couple_id, created_at);

create table public.touches (
  id           uuid primary key,               -- client-generated idempotency id
  couple_id    uuid not null references public.couples (id) on delete cascade,
  sender_id    uuid not null references auth.users (id) on delete cascade,
  pattern_id   uuid references public.touch_patterns (id) on delete set null,
  pattern_name text not null,                  -- snapshots: a touch survives pattern edits/deletes
  color        text not null,
  pattern      jsonb not null,
  created_at   timestamptz not null default now()
);
create index touches_couple_idx on public.touches (couple_id, created_at desc);
create index touches_sender_idx on public.touches (sender_id, created_at desc);

-- ================================================================ PLANE CARGO
create table public.cargo_items (
  id            uuid primary key default gen_random_uuid(),
  couple_id     uuid not null references public.couples (id) on delete cascade,
  kind          text not null check (kind in ('paper_star','tiny_letter','pressed_flower','ticket_stub',
                  'seashell','origami_crane','moon_charm','tea_bag','sticker_heart','postcard','button','ribbon')),
  earned_at     timestamptz not null default now(),
  earned_by     uuid references auth.users (id) on delete set null,
  reason        text not null check (reason in ('prompt_week','hearts_10','hold_hands','letter_opened','visit')),
  milestone_key text not null,                 -- idempotency: one award per milestone
  unique (couple_id, milestone_key)
);
create index cargo_items_couple_idx on public.cargo_items (couple_id, earned_at desc);

-- ================================================================ GUESS MY ANSWER
create table public.game_questions (
  id         uuid primary key default gen_random_uuid(),
  body       text not null unique check (char_length(body) between 1 and 140),
  options    text[] not null check (cardinality(options) between 2 and 4),
  created_at timestamptz not null default now()
);

create table public.game_rounds (
  id              uuid primary key,            -- client-generated idempotency id
  couple_id       uuid not null references public.couples (id) on delete cascade,
  asker_id        uuid not null references auth.users (id) on delete cascade,
  question_id     uuid references public.game_questions (id) on delete set null,
  question        text not null check (char_length(question) between 1 and 140),
  options         text[] not null check (cardinality(options) between 2 and 4),
  guess_choice    int,
  correct         boolean,
  revealed_choice int,                         -- asker's choice, copied here ONLY when the partner guesses
  created_at      timestamptz not null default now(),
  guessed_at      timestamptz,
  cancelled_at    timestamptz
);
create index game_rounds_couple_idx on public.game_rounds (couple_id, created_at desc);
create unique index game_rounds_one_open_per_asker on public.game_rounds (asker_id)
  where guess_choice is null and cancelled_at is null;

-- the hidden answer lives in a private table: never client-readable
create table private.game_round_secrets (
  round_id     uuid primary key references public.game_rounds (id) on delete cascade,
  asker_choice int not null
);

-- ---------------------------------------------------------------- grants + RLS
revoke all on public.touch_patterns, public.touches, public.cargo_items,
  public.game_questions, public.game_rounds from anon, authenticated;
revoke all on private.game_round_secrets from anon, authenticated;
grant select on public.touch_patterns, public.touches, public.cargo_items,
  public.game_questions, public.game_rounds to authenticated;
grant all on public.touch_patterns, public.touches, public.cargo_items,
  public.game_questions, public.game_rounds to service_role;

alter table public.touch_patterns enable row level security;
alter table public.touches        enable row level security;
alter table public.cargo_items    enable row level security;
alter table public.game_questions enable row level security;
alter table public.game_rounds    enable row level security;
alter table private.game_round_secrets enable row level security;

create policy touch_patterns_select on public.touch_patterns for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy touches_select on public.touches for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy cargo_items_select on public.cargo_items for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy game_questions_select on public.game_questions for select to authenticated
  using (true);
create policy game_rounds_select on public.game_rounds for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));

-- ---------------------------------------------------------------- interaction_days feed
create trigger touches_touch_day     after insert on public.touches     for each row execute function private.trg_touch_day();
create trigger game_rounds_touch_day after insert on public.game_rounds for each row execute function private.trg_touch_day();

create or replace function private.trg_touch_day_guess()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.guessed_at is not null and old.guessed_at is null then
    insert into private.interaction_days (couple_id, day)
    select new.couple_id, (new.guessed_at at time zone c.anchor_timezone)::date
    from public.couples c where c.id = new.couple_id
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger game_rounds_guess_day after update of guessed_at on public.game_rounds
  for each row execute function private.trg_touch_day_guess();

-- ---------------------------------------------------------------- cargo earning (triggers only)
create or replace function private.award_cargo(
  p_couple uuid, p_kind text, p_by uuid, p_reason text, p_key text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.cargo_items (couple_id, kind, earned_by, reason, milestone_key)
  values (p_couple, p_kind, p_by, p_reason, p_key)
  on conflict (couple_id, milestone_key) do nothing
  returning id into v_id;
  if v_id is not null then
    perform private.broadcast(p_couple, 'cargo_earned', jsonb_build_object(
      'id', v_id, 'kind', p_kind, 'reason', p_reason, 'earned_by', p_by));
  end if;
end $$;

-- every 10th heart tap by the couple (shared, not per-user)
create or replace function private.trg_cargo_hearts()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if new.kind <> 'heart' then return new; end if;
  select count(*) into v_n from public.taps where couple_id = new.couple_id and kind = 'heart';
  if v_n > 0 and v_n % 10 = 0 then
    perform private.award_cargo(new.couple_id,
      (array['paper_star','sticker_heart','ribbon','button'])[1 + (v_n / 10) % 4],
      new.sender_id, 'hearts_10', 'hearts:' || v_n);
  end if;
  return new;
end $$;
create trigger taps_cargo after insert on public.taps
  for each row execute function private.trg_cargo_hearts();

-- first prompt both partners answered, once per ISO week (anchor timezone)
create or replace function private.trg_cargo_prompt()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_tz text;
begin
  if exists (select 1 from public.prompt_responses r
             where r.couple_prompt_id = new.couple_prompt_id and r.user_id <> new.user_id) then
    select anchor_timezone into v_tz from public.couples where id = new.couple_id;
    perform private.award_cargo(new.couple_id, 'origami_crane', new.user_id, 'prompt_week',
      'prompt_week:' || to_char(new.created_at at time zone coalesce(v_tz, 'UTC'), 'IYYY-"W"IW'));
  end if;
  return new;
end $$;
create trigger prompt_responses_cargo after insert on public.prompt_responses
  for each row execute function private.trg_cargo_prompt();

create or replace function private.trg_cargo_hold()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  select count(*) into v_n from public.hand_holds where couple_id = new.couple_id;
  perform private.award_cargo(new.couple_id,
    (array['moon_charm','pressed_flower','seashell','tea_bag'])[1 + v_n % 4],
    new.user_id, 'hold_hands', 'hold:' || new.id);
  return new;
end $$;
create trigger hand_holds_cargo after insert on public.hand_holds
  for each row execute function private.trg_cargo_hold();

create or replace function private.trg_cargo_letter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.opened_at is null and new.opened_at is not null then
    perform private.award_cargo(new.couple_id, 'tiny_letter', new.recipient_id, 'letter_opened', 'letter:' || new.id);
  end if;
  return new;
end $$;
create trigger letters_cargo after update of opened_at on public.letters
  for each row execute function private.trg_cargo_letter();
-- Visit-landing cargo ('postcard' / 'ticket_stub', reason 'visit') is NOT wired: couples.next_visit_at
-- passing has no event to hook. A later cron may call private.award_cargo(couple,'postcard',null,'visit','visit:'||date).

-- ---------------------------------------------------------------- RPCs: touch language
create or replace function public.save_touch_pattern(p_id uuid, p_name text, p_color text, p_pattern jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; v_name text := btrim(p_name); v_existing uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  if p_id is null then perform private.err('INVALID_PATTERN'); end if;
  if v_name is null or char_length(v_name) not between 1 and 24 then perform private.err('INVALID_NAME'); end if;
  if p_color is null or p_color not in ('blush','butter','lavender','sky','mint','rose') then
    perform private.err('INVALID_COLOR');
  end if;
  if not private.valid_touch_pattern(p_pattern) then perform private.err('INVALID_PATTERN'); end if;
  perform pg_advisory_xact_lock(hashtextextended('touchpat:' || v_couple::text, 0));
  select couple_id into v_existing from public.touch_patterns where id = p_id;
  if found then
    if v_existing <> v_couple then perform private.err('PATTERN_NOT_FOUND'); end if;
    update public.touch_patterns
       set name = v_name, color = p_color, pattern = p_pattern, updated_at = now()
     where id = p_id;
  else
    if (select count(*) from public.touch_patterns where couple_id = v_couple) >= 12 then
      perform private.err('PATTERN_LIMIT');
    end if;
    insert into public.touch_patterns (id, couple_id, created_by, name, color, pattern)
    values (p_id, v_couple, uid, v_name, p_color, p_pattern);
  end if;
  return p_id;
end $$;

create or replace function public.delete_touch_pattern(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_rows int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  delete from public.touch_patterns where id = p_id and couple_id = v_couple;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then perform private.err('PATTERN_NOT_FOUND'); end if;
end $$;

-- p_pattern_id null = the built-in default heart pattern
create or replace function public.send_touch(p_client_id uuid, p_pattern_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_tz text; v_name text; v_count int; v_rows int;
  v_pname text; v_color text; v_pattern jsonb; v_lq text := chr(8220); v_rq text := chr(8221);
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  v_to := case when v_couple is null then null else private.partner_of(v_couple, uid) end;
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  perform pg_advisory_xact_lock(hashtextextended('touch:' || uid::text, 0));
  if exists (select 1 from public.touches where id = p_client_id) then return p_client_id; end if; -- replay
  if p_pattern_id is null then
    v_pname := 'Heart'; v_color := 'blush';
    v_pattern := '[{"on_ms":120,"off_ms":120},{"on_ms":120,"off_ms":600}]'::jsonb;
  else
    select name, color, pattern into v_pname, v_color, v_pattern
      from public.touch_patterns where id = p_pattern_id and couple_id = v_couple;
    if not found then perform private.err('PATTERN_NOT_FOUND'); end if;
  end if;
  select timezone, coalesce(display_name, 'Your partner') into v_tz, v_name from public.profiles where id = uid;
  select count(*) into v_count from public.touches
   where sender_id = uid and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if v_count >= 100 then perform private.err('RATE_LIMITED'); end if;
  insert into public.touches (id, couple_id, sender_id, pattern_id, pattern_name, color, pattern)
  values (p_client_id, v_couple, uid, p_pattern_id, v_pname, v_color, v_pattern)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return p_client_id; end if;
  perform private.broadcast(v_couple, 'touch', jsonb_build_object(
    'id', p_client_id, 'pattern_id', p_pattern_id, 'name', v_pname, 'color', v_color,
    'pattern', v_pattern, 'sender_id', uid));
  -- awake -> alert now; asleep -> silent row + one digest at sleep_end
  perform private.notify_user(v_to, 'touch', v_name,
    v_name || ' sent you ' || v_lq || v_pname || v_rq,
    jsonb_build_object('couple_id', v_couple, 'sender_id', uid, 'touch_id', p_client_id), 'touch');
  return p_client_id;
end $$;

-- ---------------------------------------------------------------- RPC: cargo
create or replace function public.get_cargo()
returns table (id uuid, kind text, earned_at timestamptz, earned_by uuid, reason text)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  return query
    select c.id, c.kind, c.earned_at, c.earned_by, c.reason
    from public.cargo_items c where c.couple_id = v_couple
    order by c.earned_at desc, c.id;
end $$;

-- ---------------------------------------------------------------- RPCs: guess my answer
create or replace function public.start_guess_round(
  p_client_id uuid, p_question_id uuid, p_custom text, p_options text[], p_choice int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_q text; v_opts text[]; v_name text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  v_to := case when v_couple is null then null else private.partner_of(v_couple, uid) end;
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  if p_client_id is null then perform private.err('INVALID_ROUND'); end if;
  if exists (select 1 from public.game_rounds where id = p_client_id and asker_id = uid) then
    return p_client_id;                                           -- idempotent replay
  end if;
  if p_question_id is not null then
    select body, options into v_q, v_opts from public.game_questions where id = p_question_id;
    if not found then perform private.err('QUESTION_NOT_FOUND'); end if;
  else
    v_q := btrim(p_custom);
    v_opts := p_options;
    if v_q is null or char_length(v_q) not between 1 and 140 then perform private.err('INVALID_ROUND'); end if;
    if v_opts is null or cardinality(v_opts) not between 2 and 4
       or exists (select 1 from unnest(v_opts) o where o is null or char_length(btrim(o)) not between 1 and 60) then
      perform private.err('INVALID_ROUND');
    end if;
  end if;
  if p_choice is null or p_choice not between 0 and cardinality(v_opts) - 1 then
    perform private.err('INVALID_CHOICE');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('game:' || uid::text, 0));
  if exists (select 1 from public.game_rounds
             where asker_id = uid and guess_choice is null and cancelled_at is null) then
    perform private.err('ROUND_OPEN');
  end if;
  insert into public.game_rounds (id, couple_id, asker_id, question_id, question, options)
  values (p_client_id, v_couple, uid, p_question_id, v_q, v_opts);
  insert into private.game_round_secrets (round_id, asker_choice) values (p_client_id, p_choice);
  perform private.broadcast(v_couple, 'game_round', jsonb_build_object(
    'id', p_client_id, 'asker_id', uid, 'question', v_q, 'options', to_jsonb(v_opts), 'status', 'open'));
  select coalesce(display_name, 'Your partner') into v_name from public.profiles where id = uid;
  perform private.notify_user(v_to, 'game_round', v_name, v_name || ' has a question for you',
    jsonb_build_object('couple_id', v_couple, 'round_id', p_client_id, 'asker_id', uid), 'game_round');
  return p_client_id;
end $$;

create or replace function public.submit_guess(p_round_id uuid, p_choice int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; r public.game_rounds; v_ans int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  select * into r from public.game_rounds where id = p_round_id for update;
  if not found or r.couple_id <> v_couple or r.cancelled_at is not null then
    perform private.err('ROUND_NOT_FOUND');
  end if;
  if r.asker_id = uid then perform private.err('NOT_YOUR_ROUND'); end if;
  if r.guess_choice is not null then perform private.err('ALREADY_GUESSED'); end if;
  if p_choice is null or p_choice not between 0 and cardinality(r.options) - 1 then
    perform private.err('INVALID_CHOICE');
  end if;
  select asker_choice into v_ans from private.game_round_secrets where round_id = r.id;
  update public.game_rounds
     set guess_choice = p_choice, correct = (p_choice = v_ans), revealed_choice = v_ans, guessed_at = now()
   where id = r.id;
  perform private.broadcast(v_couple, 'game_guess', jsonb_build_object(
    'id', r.id, 'guesser_id', uid, 'guess_choice', p_choice, 'correct', p_choice = v_ans, 'asker_choice', v_ans));
  return jsonb_build_object('correct', p_choice = v_ans, 'asker_choice', v_ans);
end $$;

create or replace function public.cancel_guess_round(p_round_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; r public.game_rounds;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  select * into r from public.game_rounds where id = p_round_id for update;
  if not found or r.couple_id <> v_couple or r.cancelled_at is not null then
    perform private.err('ROUND_NOT_FOUND');
  end if;
  if r.asker_id <> uid then perform private.err('NOT_YOUR_ROUND'); end if;
  if r.guess_choice is not null then perform private.err('ALREADY_GUESSED'); end if;
  update public.game_rounds set cancelled_at = now() where id = r.id;
  perform private.broadcast(v_couple, 'game_round', jsonb_build_object(
    'id', r.id, 'asker_id', uid, 'status', 'cancelled'));
end $$;

-- rounds with the asker's choice shown only to the asker, or to everyone once guessed
create or replace function public.get_game_rounds(p_limit int default 30)
returns table (id uuid, asker_id uuid, question text, options text[], asker_choice int,
               guess_choice int, correct boolean, created_at timestamptz, guessed_at timestamptz,
               cancelled_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  return query
    select r.id, r.asker_id, r.question, r.options,
           case when r.asker_id = uid or r.guess_choice is not null then s.asker_choice end,
           r.guess_choice, r.correct, r.created_at, r.guessed_at, r.cancelled_at
    from public.game_rounds r
    join private.game_round_secrets s on s.round_id = r.id
    where r.couple_id = v_couple
    order by r.created_at desc, r.id
    limit greatest(1, least(coalesce(p_limit, 30), 100));
end $$;

-- ---------------------------------------------------------------- seed: game_questions (idempotent)
insert into public.game_questions (body, options)
select v.body, v.options from (values
  ('If I had a free Saturday in your city, where would I go first?',
    array['A bakery you swear by','The long way along the water','A bookshop with a cat','Your favourite corner of a park']),
  ('Which small thing makes my morning better?',
    array['Coffee made by someone else','Ten quiet minutes','A song stuck in my head','Sunlight on the floor']),
  ('What would I order at 1 a.m. after a long day?',
    array['Cheesy fries','Instant noodles with an egg','Cereal, no shame','Whatever is leftover in the fridge']),
  ('Which of these would make me laugh hardest?',
    array['A badly dubbed video','You doing an impression of me','A pet doing something silly','A cringey old photo']),
  ('What is my go-to comfort show energy?',
    array['A cosy baking competition','A show I have seen five times','True crime with snacks','Something animated and gentle']),
  ('If we got a surprise free weekend, what would I pick?',
    array['A cabin with no signal','A city with great food','A beach and nothing else','Staying home and doing nothing']),
  ('Which season do I secretly love most?',
    array['The first warm week of spring','Long gold summer evenings','Crunchy autumn walks','Dark cosy winter nights']),
  ('What do I do when I cannot sleep?',
    array['Scroll until my eyes hurt','Make tea and stare at the wall','Replay conversations in my head','Get up and tidy something']),
  ('What is the thing I would grab first leaving a burning house, after people and pets?',
    array['My phone','An old photo or letter','My favourite jumper','My laptop']),
  ('Which compliment lands best with me?',
    array['You are so good at that','You make everything lighter','I noticed how hard you tried','You look great today']),
  ('What would I want for my next birthday dinner?',
    array['A tiny place, just us','A big loud table of friends','You cooking something simple','Takeaway on the sofa']),
  ('What is my ideal way to spend a rainy day?',
    array['Blanket, book, window','A long movie marathon','Baking something','Going out anyway, with an umbrella']),
  ('Which of these jobs would I be best at for one day?',
    array['Lighthouse keeper','Bookshop owner','Baker at 4 a.m.','Tour guide for my hometown']),
  ('What is my honest first reaction to a surprise plan?',
    array['Excited immediately','Need five minutes to adjust','Ask a lot of questions','Check the weather first']),
  ('What do I miss most when we are apart?',
    array['Your voice in the room','Having someone to say goodnight to','Our silly routines','Your terrible jokes']),
  ('Which snack would I pick for a long train ride?',
    array['Salty crisps','Something chocolate','Fruit I will not finish','A sandwich I made too early']),
  ('Where would I want to wake up tomorrow?',
    array['A seaside town','A mountain hut','A busy hotel in a new city','Right here, but with no alarm']),
  ('What is my favourite kind of silence?',
    array['Both of us reading','A car ride at night','Waking up slowly','Walking, not talking']),
  ('Which of these would I happily do once but never again?',
    array['A very long hike','A karaoke night','A cold-water swim','A surprise-party hosting job']),
  ('What song would I put on to cheer us up?',
    array['An old favourite from school','Something upbeat and cheesy','A soft acoustic one','A song from our first month']),
  ('What is the most "me" thing in my bag or pockets right now?',
    array['A lip balm, always','Three half-used pens','A crumpled receipt','Headphones with tangled wires']),
  ('What would I say is my biggest small fear?',
    array['Missing a train by a minute','Forgetting someone''s name','Phone at one percent','Being late to something important']),
  ('Which kind of gift would I like more?',
    array['Something handmade','Something I mentioned once','Tickets to do something together','A handwritten note']),
  ('What would I cook if I wanted to impress you?',
    array['Pasta, done properly','A big breakfast','Something spicy and ambitious','Whatever my mum makes']),
  ('Which part of the day am I at my best?',
    array['Early, before the world wakes','Mid-morning with coffee','Late afternoon','After 10 p.m.']),
  ('What would I want us to learn together?',
    array['A language','To cook one hard dish','To dance a little','To fix or build something']),
  ('How do I like to be comforted after a bad day?',
    array['A long hug, no talking','Talking it all out','A distraction and a laugh','Food, then space']),
  ('If I could teleport to you for exactly one hour, what would I want to do?',
    array['Walk somewhere you love','Cook and eat together','Just sit close and talk','Watch the sunset']),
  ('Which of these small rituals would I pick for us?',
    array['A goodnight call, no matter what','A photo of the sky each day','A shared playlist','A letter once a month']),
  ('What is my honest favourite part of a trip?',
    array['The planning beforehand','The food','The wandering with no plan','Coming home and telling everyone'])
) as v(body, options)
on conflict (body) do nothing;

-- ---------------------------------------------------------------- function grants
revoke all on function
  private.valid_touch_pattern(jsonb), private.trg_touch_day_guess(),
  private.award_cargo(uuid, text, uuid, text, text),
  private.trg_cargo_hearts(), private.trg_cargo_prompt(), private.trg_cargo_hold(), private.trg_cargo_letter()
  from public, anon, authenticated;

revoke all on function
  public.save_touch_pattern(uuid, text, text, jsonb), public.delete_touch_pattern(uuid),
  public.send_touch(uuid, uuid), public.get_cargo(),
  public.start_guess_round(uuid, uuid, text, text[], int), public.submit_guess(uuid, int),
  public.cancel_guess_round(uuid), public.get_game_rounds(int)
  from public, anon;
grant execute on function
  public.save_touch_pattern(uuid, text, text, jsonb), public.delete_touch_pattern(uuid),
  public.send_touch(uuid, uuid), public.get_cargo(),
  public.start_guess_round(uuid, uuid, text, text[], int), public.submit_guess(uuid, int),
  public.cancel_guess_round(uuid), public.get_game_rounds(int)
  to authenticated;
