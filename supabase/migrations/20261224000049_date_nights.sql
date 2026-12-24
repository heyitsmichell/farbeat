-- Phase 3b: date nights and bucket list. See docs/CONTRACT-dates-3b-2026-12-24.md.
-- Clients get no table access to the new tables: every read and write goes through the RPCs below.
-- A partner's like that has not matched never leaves the server.

-- ---------------------------------------------------------------- outbox kinds (list from 0047 + three)
alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('vibe','vibe_urgent','prompt_answered','date_match','memory_added','digest',
    'entitlement_refresh','visit_live_activity','tap','heartbeat','tuck_in','letter_sent','letter_opened','weather_updated',
    'hug','touch','game_round','voice','call_proposal','doodle','ritual','trial_reminder',
    'song','focus','draw','game','listen_invite','listen_jam','listen_date','visit_planned','fund_milestone',
    'date_planned','date_reminder','date_started'));

create or replace function private.notify_category(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'tap' then 'hearts' when 'heartbeat' then 'hearts' when 'hug' then 'hearts' when 'touch' then 'hearts'
    when 'tuck_in' then 'hearts' when 'letter_sent' then 'hearts' when 'letter_opened' then 'hearts'
    when 'prompt_answered' then 'prompt'
    when 'voice' then 'voice'
    when 'doodle' then 'doodles' when 'memory_added' then 'doodles' when 'song' then 'doodles' when 'draw' then 'doodles'
    when 'listen_invite' then 'doodles' when 'listen_jam' then 'doodles'
    when 'vibe' then 'call' when 'vibe_urgent' then 'call' when 'call_proposal' then 'call'
    when 'visit_live_activity' then 'visit' when 'visit_planned' then 'visit' when 'fund_milestone' then 'visit'
    when 'ritual' then 'rituals' when 'game_round' then 'rituals' when 'date_match' then 'rituals' when 'focus' then 'rituals'
    when 'listen_date' then 'rituals'
    when 'date_planned' then 'rituals' when 'date_reminder' then 'rituals' when 'date_started' then 'rituals'
    when 'game' then 'games'
    when 'digest' then 'digest'
    else null
  end
$$;

-- ---------------------------------------------------------------- jsonb validators
-- case expressions, so no cast or length call ever runs on the wrong json type
create or replace function private.date_steps_ok(p jsonb, p_custom boolean)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) not between 1 and 8 then false
    else not exists (
      select 1 from jsonb_array_elements(p) as e(s)
       where not coalesce(case when jsonb_typeof(s) <> 'object' then false else
              s - array['title','body','kind','seconds','feature','first'] = '{}'::jsonb
          and jsonb_typeof(s->'title') = 'string' and char_length(btrim(s->>'title', E' \t\r\n')) between 1 and 60
          and (s->'body' is null or jsonb_typeof(s->'body') in ('string','null'))
          and char_length(coalesce(s->>'body','')) <= 240
          and s->>'kind' in ('do','timer','question','feature')
          and (not p_custom or s->>'kind' <> 'feature')
          and case when s->>'kind' = 'timer' then
                     case when jsonb_typeof(s->'seconds') = 'number'
                          then (s->>'seconds')::numeric between 10 and 7200 and (s->>'seconds') ~ '^[0-9]+$'
                          else false end
                   else s->>'seconds' is null end
          and case when s->>'kind' = 'feature' then s->>'feature' in ('draw','listen','letter','bucket','ideas')
                   else s->>'feature' is null end
          and (s->>'first' is null or s->>'first' in ('one','other'))
        end, false))
  end
$$;

create or replace function private.date_prep_ok(p jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) > 5 then false
    else not exists (select 1 from jsonb_array_elements(p) as e(x)
                      where case when jsonb_typeof(x) <> 'string' then true
                                 else char_length(x #>> '{}') not between 1 and 120 end)
  end
$$;

-- ---------------------------------------------------------------- tables
create table public.date_kits (
  id             uuid primary key,
  slug           text unique,
  couple_id      uuid references public.couples (id) on delete cascade,   -- set for a couple's own date
  created_by     uuid references auth.users (id) on delete set null,
  title          text not null check (char_length(title) between 1 and 80),
  summary        text not null default '' check (char_length(summary) <= 160),
  minutes        int not null check (minutes between 5 and 180),
  budget         int not null default 0 check (budget between 0 and 3),
  quiet          boolean not null default false,
  needs_kitchen  boolean not null default false,
  works_together boolean not null default false,
  is_free        boolean not null default false,
  art            text,
  position       int not null default 0,
  prep           jsonb not null default '[]'::jsonb check (private.date_prep_ok(prep)),
  steps          jsonb not null check (private.date_steps_ok(steps, false)),
  published_at   timestamptz default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((couple_id is null) = (slug is not null)),
  check (couple_id is null or private.date_steps_ok(steps, true))
);
create index date_kits_couple_idx on public.date_kits (couple_id) where couple_id is not null;

create table public.date_kit_likes (
  couple_id  uuid not null references public.couples (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  kit_id     uuid not null references public.date_kits (id) on delete cascade,
  liked      boolean not null,
  updated_at timestamptz not null default now(),
  primary key (couple_id, user_id, kit_id)
);

-- matched_at goes null when a like is taken back; the row stays so the push never repeats
create table public.date_kit_matches (
  couple_id   uuid not null references public.couples (id) on delete cascade,
  kit_id      uuid not null references public.date_kits (id) on delete cascade,
  matched_at  timestamptz,
  notified_at timestamptz,
  primary key (couple_id, kit_id)
);

create table public.date_prep (
  couple_id  uuid not null references public.couples (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  kit_id     uuid not null references public.date_kits (id) on delete cascade,
  done       int[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (couple_id, user_id, kit_id)
);

create table public.date_sessions (
  id               uuid primary key,
  couple_id        uuid not null references public.couples (id) on delete cascade,
  kit_id           uuid references public.date_kits (id) on delete set null,
  title            text not null,
  minutes          int not null,
  steps            jsonb,                 -- copied from the kit when the date starts
  created_by       uuid references auth.users (id) on delete set null,
  planned_at       timestamptz,
  set_at           timestamptz,           -- when planned_at was last chosen
  started_at       timestamptz,
  started_by       uuid references auth.users (id) on delete set null,
  step             int not null default 1 check (step >= 0),  -- 0 = ready check
  step_by          uuid references auth.users (id) on delete set null,
  step_at          timestamptz,
  timer_step       int,
  timer_ends_at    timestamptz,
  timer_left_s     int,
  ready            jsonb not null default '{}'::jsonb,
  finished_at      timestamptz,
  cancelled_at     timestamptz,
  free_plan        boolean not null default false,
  free_used        boolean not null default false,  -- survives a change of time after the reminder
  day_reminded_at  timestamptz,
  hour_reminded_at timestamptz,
  memory_id        uuid references public.memories (id) on delete set null,
  saved_at         timestamptz,           -- once per date, even if the memory is deleted later
  created_at       timestamptz not null default clock_timestamp()
);
create unique index date_sessions_planned_uq on public.date_sessions (couple_id)
  where started_at is null and cancelled_at is null and finished_at is null;
create unique index date_sessions_live_uq on public.date_sessions (couple_id)
  where started_at is not null and finished_at is null;
create index date_sessions_past_idx on public.date_sessions (couple_id, started_at desc);

alter table public.date_kits        enable row level security;
alter table public.date_kit_likes   enable row level security;
alter table public.date_kit_matches enable row level security;
alter table public.date_prep        enable row level security;
alter table public.date_sessions    enable row level security;
revoke all on public.date_kits, public.date_kit_likes, public.date_kit_matches, public.date_prep, public.date_sessions
  from public, anon, authenticated;
grant all on public.date_kits, public.date_kit_likes, public.date_kit_matches, public.date_prep, public.date_sessions
  to service_role;

alter table public.visit_items
  add column wish_id uuid references public.vault_items (id) on delete set null,
  add column kit_id uuid references public.date_kits (id) on delete set null,
  add column wish_ticked boolean not null default false;
create index visit_items_wish_idx on public.visit_items (wish_id) where wish_id is not null;

-- ---------------------------------------------------------------- the 12 launch dates
insert into public.date_kits (id, slug, title, summary, minutes, budget, quiet, needs_kitchen, works_together, is_free, position, prep, steps) values
  ('0da7e000-0000-4000-8000-000000000001','walk-my-city','Walk me through your city','One of you walks. The other comes along on the call.',30,0,false,false,false,true,1,
   '["Pick a short route you like", "Charge your phone", "Bring headphones"]',
   '[{"title": "Where are we?", "body": "Whoever is walking: show the street and say what you’d usually do here.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "Somewhere ordinary", "body": "Your shop, your bus stop, your bench. The everyday places count most.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "Pick a turn", "body": "Whoever is at home chooses: left or right?", "kind": "do", "seconds": null, "feature": null, "first": "other"}, {"title": "Something only locals know", "body": "What would a visitor walk straight past?", "kind": "question", "seconds": null, "feature": null, "first": "one"}, {"title": "A place for us", "body": "Where on this walk would you take me first?", "kind": "question", "seconds": null, "feature": null, "first": "other"}, {"title": "One last view", "body": "Stop somewhere you like. Stay quiet together for a moment.", "kind": "do", "seconds": null, "feature": null, "first": null}]'),
  ('0da7e000-0000-4000-8000-000000000002','taste-test','Corner-shop taste test','Three snacks each from a shop near you. Taste, rate, crown a winner.',60,1,false,false,true,true,2,
   '["Buy 3 snacks from a shop near you", "Choose ones they haven’t tried", "Pour yourself a drink"]',
   '[{"title": "Show what you got", "body": "One at a time. Say why you picked each one.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "First bites", "body": "Start with the one you’re most sure about.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "The strangest one", "body": "Open the snack you’re least sure about. Eyes closed, first bite together.", "kind": "timer", "seconds": 120, "feature": null, "first": null}, {"title": "Rate them all", "body": "Out of ten, on three. No changing your answer.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "The story behind one", "body": "Which of these reminds you of something?", "kind": "question", "seconds": null, "feature": null, "first": "one"}, {"title": "Crown a winner", "body": "Agree on one. The loser owes the winner a pack of it.", "kind": "do", "seconds": null, "feature": null, "first": null}]'),
  ('0da7e000-0000-4000-8000-000000000003','question-night','Question night','Six questions, no wrong answers.',30,0,true,false,true,true,3,
   '["Get comfortable", "Put other apps away"]',
   '[{"title": "Ask each other", "body": "What made you smile this week?", "kind": "question", "seconds": null, "feature": null, "first": "one"}, {"title": "Ask each other", "body": "What did you want to be when you were ten?", "kind": "question", "seconds": null, "feature": null, "first": "other"}, {"title": "Another question", "body": "What’s something small I do that you like?", "kind": "question", "seconds": null, "feature": null, "first": "one"}, {"title": "Another question", "body": "Which day of us would you live again?", "kind": "question", "seconds": null, "feature": null, "first": "other"}, {"title": "A bigger one", "body": "What do you hope is different a year from now?", "kind": "question", "seconds": null, "feature": null, "first": "one"}, {"title": "Your own question", "body": "Ask one thing you’ve been wondering.", "kind": "question", "seconds": null, "feature": null, "first": "other"}]'),
  ('0da7e000-0000-4000-8000-000000000004','portrait-swap','Portrait swap','Draw each other, then show the results.',30,0,true,false,true,false,4,
   '["Find good light", "Sit where they can see your face"]',
   '[{"title": "Settle in", "body": "Prop up your phone so your face is easy to see.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "Study each other", "body": "One minute, no talking. Notice something new.", "kind": "timer", "seconds": 60, "feature": null, "first": null}, {"title": "Draw each other", "body": "Five minutes. No peeking at the call.", "kind": "feature", "seconds": null, "feature": "draw", "first": null}, {"title": "The big reveal", "body": "Show them on three.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "Name your portrait", "body": "What would the museum label say?", "kind": "question", "seconds": null, "feature": null, "first": "one"}]'),
  ('0da7e000-0000-4000-8000-000000000005','two-city-picnic','Two-city picnic','The same meal, outdoors, each in your own city.',60,1,false,false,false,false,5,
   '["Agree on one simple meal", "Find a spot outside, or by a window", "Bring something to sit on"]',
   '[{"title": "Show your spot", "body": "Turn the camera around. What can you hear?", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "Unpack together", "body": "Lay out your food and compare.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "First bite, same time", "body": "Count to three.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "People watching", "body": "Who’s nearby, and what’s their story?", "kind": "question", "seconds": null, "feature": null, "first": "one"}, {"title": "Cloud report", "body": "What does your sky look like right now?", "kind": "question", "seconds": null, "feature": null, "first": "other"}, {"title": "The next picnic", "body": "Where should we have this one in person?", "kind": "question", "seconds": null, "feature": null, "first": "one"}]'),
  ('0da7e000-0000-4000-8000-000000000006','read-to-me','Read to me','Take turns reading a chapter aloud.',30,0,true,false,true,false,6,
   '["Pick a book or a short story", "Make something warm to drink"]',
   '[{"title": "Why this one?", "body": "Say why you chose it, without giving anything away.", "kind": "question", "seconds": null, "feature": null, "first": "one"}, {"title": "First reader", "body": "Read aloud. The other one just listens.", "kind": "timer", "seconds": 480, "feature": null, "first": "one"}, {"title": "Swap", "body": "Carry on from the same page, or start your own.", "kind": "timer", "seconds": 480, "feature": null, "first": "other"}, {"title": "Best line", "body": "Which sentence do you want to keep?", "kind": "question", "seconds": null, "feature": null, "first": "other"}, {"title": "Leave a bookmark", "body": "Agree where you’ll start next time.", "kind": "do", "seconds": null, "feature": null, "first": null}]'),
  ('0da7e000-0000-4000-8000-000000000007','same-dish','Same dish, two kitchens','One recipe, cooked at the same time.',90,1,false,true,false,false,7,
   '["Agree on one recipe", "Buy the ingredients", "Read the recipe once", "Clear some space"]',
   '[{"title": "Show your ingredients", "body": "Lay everything out. Anything missing? Decide what to swap.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "Chop and prep", "body": "Work at the same pace. Ask for help.", "kind": "timer", "seconds": 900, "feature": null, "first": null}, {"title": "Heat on", "body": "Cook together. Pause it whenever you need to.", "kind": "timer", "seconds": 1200, "feature": null, "first": null}, {"title": "Taste and fix", "body": "What does yours need? Describe it.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "Plate it up", "body": "Make it look good, then show each other.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "Eat together", "body": "Sit down properly. No standing at the counter.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "The verdict", "body": "Whose looks better, and whose tastes better?", "kind": "question", "seconds": null, "feature": null, "first": "one"}]'),
  ('0da7e000-0000-4000-8000-000000000008','museum-night','Museum night','Walk through an online museum together.',60,0,true,false,true,false,8,
   '["Find a museum with a free online tour", "Open it on a bigger screen if you can"]',
   '[{"title": "Pick a room", "body": "One of you chooses where to start.", "kind": "do", "seconds": null, "feature": null, "first": "one"}, {"title": "Find a favourite", "body": "Look around on your own. Pick one piece.", "kind": "timer", "seconds": 300, "feature": null, "first": null}, {"title": "Show me", "body": "Take turns. Say what caught your eye.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "Take one home", "body": "Which one goes on our wall?", "kind": "question", "seconds": null, "feature": null, "first": "other"}, {"title": "Make up its story", "body": "What happened just before this moment?", "kind": "question", "seconds": null, "feature": null, "first": "one"}, {"title": "The gift shop", "body": "What would you have bought me?", "kind": "question", "seconds": null, "feature": null, "first": "other"}]'),
  ('0da7e000-0000-4000-8000-000000000009','time-capsule','Time capsule night','Write each other a letter to open in a year.',60,0,true,false,true,false,9,
   '["Think of one thing you want them to know in a year"]',
   '[{"title": "Right now", "body": "What does an ordinary day look like for us today?", "kind": "question", "seconds": null, "feature": null, "first": "one"}, {"title": "A guess", "body": "What will be different in a year?", "kind": "question", "seconds": null, "feature": null, "first": "other"}, {"title": "Write your letters", "body": "Write to each other. Choose a date a year from now.", "kind": "feature", "seconds": null, "feature": "letter", "first": null}, {"title": "One hint", "body": "Tell them one word that’s in your letter.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "A promise for the day", "body": "How will we open them?", "kind": "question", "seconds": null, "feature": null, "first": "one"}]'),
  ('0da7e000-0000-4000-8000-000000000010','dream-trip','Plan our dream trip','One place, one evening of planning.',60,0,true,false,true,false,10,
   '["Think of three places", "Be ready to argue for one"]',
   '[{"title": "Three each", "body": "Say your three places. No explaining yet.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "Make your case", "body": "Two minutes for your favourite. Then swap.", "kind": "timer", "seconds": 120, "feature": null, "first": "one"}, {"title": "Choose one", "body": "Agree on a place for tonight. It doesn’t have to be forever.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "The perfect day there", "body": "Morning, afternoon, evening. What do we do?", "kind": "question", "seconds": null, "feature": null, "first": "other"}, {"title": "Save it", "body": "Add it to your bucket list.", "kind": "feature", "seconds": null, "feature": "bucket", "first": null}, {"title": "One first step", "body": "What’s one small thing we could do this month?", "kind": "question", "seconds": null, "feature": null, "first": "one"}]'),
  ('0da7e000-0000-4000-8000-000000000011','show-and-tell','Show and tell','Three things from your life, and the stories behind them.',30,0,true,false,true,false,11,
   '["Find something from when you were small", "Find something you’d save first", "Find something that makes you laugh"]',
   '[{"title": "From when you were small", "body": "Show it. Who gave it to you?", "kind": "question", "seconds": null, "feature": null, "first": "one"}, {"title": "The one you’d save", "body": "Why this one?", "kind": "question", "seconds": null, "feature": null, "first": "other"}, {"title": "The one that makes you laugh", "body": "Tell the story.", "kind": "question", "seconds": null, "feature": null, "first": "one"}, {"title": "Something of mine", "body": "What do you have that makes you think of me?", "kind": "question", "seconds": null, "feature": null, "first": "other"}, {"title": "Bring it next time", "body": "Choose one thing to show in person on your next visit.", "kind": "do", "seconds": null, "feature": null, "first": null}]'),
  ('0da7e000-0000-4000-8000-000000000012','soundtrack','Soundtrack of us','Three songs each, and why.',60,0,false,false,true,false,12,
   '["Pick three songs", "Know why you picked each one"]',
   '[{"title": "Rules", "body": "Three songs each. Take turns. Say why before you play it.", "kind": "do", "seconds": null, "feature": null, "first": null}, {"title": "How we met", "body": "Which song sounds like the beginning?", "kind": "question", "seconds": null, "feature": null, "first": "one"}, {"title": "Press play", "body": "Open the room and add your songs.", "kind": "feature", "seconds": null, "feature": "listen", "first": null}, {"title": "The one that surprised you", "body": "Which pick didn’t you expect?", "kind": "question", "seconds": null, "feature": null, "first": "other"}, {"title": "Our song", "body": "Agree on one from tonight.", "kind": "do", "seconds": null, "feature": null, "first": null}]')
on conflict (id) do update set slug=excluded.slug, title=excluded.title, summary=excluded.summary, minutes=excluded.minutes, budget=excluded.budget, quiet=excluded.quiet, needs_kitchen=excluded.needs_kitchen, works_together=excluded.works_together, is_free=excluded.is_free, position=excluded.position, prep=excluded.prep, steps=excluded.steps, updated_at=now();

alter table public.date_cards add column kit_id uuid references public.date_kits (id) on delete set null;
update public.date_cards set kit_id = '0da7e000-0000-4000-8000-000000000007'
 where title = 'Cook the same recipe on video';

-- ---------------------------------------------------------------- bucket wishes are written by RPC only
drop policy if exists vault_insert on public.vault_items;
create policy vault_insert on public.vault_items for insert to authenticated
  with check (kind <> 'bucket'
              and couple_id = (select private.get_my_couple_id())
              and created_by = (select auth.uid())
              and (secret_gift_for_user_id is null or secret_gift_for_user_id = (select private.partner_id()))
              and (select private.is_couple_premium(couple_id)));
drop policy if exists vault_update on public.vault_items;
create policy vault_update on public.vault_items for update to authenticated
  using (kind <> 'bucket'
         and couple_id = (select private.get_my_couple_id())
         and created_by = (select auth.uid())
         and (secret_gift_for_user_id is null or secret_gift_for_user_id <> (select auth.uid())))
  with check (kind <> 'bucket'
              and couple_id = (select private.get_my_couple_id())
              and created_by = (select auth.uid())
              and (secret_gift_for_user_id is null or secret_gift_for_user_id = (select private.partner_id())));
drop policy if exists vault_delete on public.vault_items;
create policy vault_delete on public.vault_items for delete to authenticated
  using (kind <> 'bucket'
         and couple_id = (select private.get_my_couple_id())
         and created_by = (select auth.uid())
         and (secret_gift_for_user_id is null or secret_gift_for_user_id <> (select auth.uid())));

-- ---------------------------------------------------------------- helpers
-- a date left in the ready check (step 0) is not one the couple had: not past, not "last done",
-- cannot be saved, keeps the Before ticks and does not use up the free plan
create or replace function private.date_kit_for(p_kit uuid, p_couple uuid)
returns public.date_kits language plpgsql security definer set search_path = '' as $$
declare k public.date_kits;
begin
  select * into k from public.date_kits
   where id = p_kit and published_at is not null and (couple_id is null or couple_id = p_couple);
  if not found then perform private.err('NOT_FOUND'); end if;
  return k;
end $$;

create or replace function private.date_kit_json(k public.date_kits, p_couple uuid, p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', k.id, 'slug', k.slug, 'title', k.title, 'summary', k.summary, 'minutes', k.minutes, 'budget', k.budget,
    'quiet', k.quiet, 'needs_kitchen', k.needs_kitchen, 'works_together', k.works_together, 'is_free', k.is_free,
    'custom', k.couple_id is not null,
    'playable', k.is_free or private.is_couple_premium(p_couple),
    'liked', (select l.liked from public.date_kit_likes l
               where l.couple_id = p_couple and l.user_id = p_user and l.kit_id = k.id),
    'matched', exists (select 1 from public.date_kit_matches m
                        where m.couple_id = p_couple and m.kit_id = k.id and m.matched_at is not null),
    'position', k.position, 'art', k.art)
$$;

create or replace function private.date_free_used(p_couple uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.date_sessions
                  where couple_id = p_couple and free_plan
                    and ((started_at is not null and step >= 1) or free_used or hour_reminded_at is not null))
$$;

-- finished everywhere: stamped, or two hours after it started
create or replace function private.date_finished_at(s public.date_sessions)
returns timestamptz language sql stable set search_path = '' as $$
  select coalesce(s.finished_at,
                  case when s.started_at + interval '2 hours' <= now() then s.started_at + interval '2 hours' end)
$$;

create or replace function private.date_planned_json(s public.date_sessions)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'kit_id', s.kit_id, 'title', s.title, 'minutes', s.minutes,
                            'planned_at', s.planned_at, 'free_plan', s.free_plan)
$$;

create or replace function private.date_session_json(s public.date_sessions, p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id, 'kit_id', s.kit_id, 'title', s.title, 'minutes', s.minutes, 'steps', s.steps,
    'step', s.step, 'step_by', s.step_by, 'step_at', s.step_at, 'step_count', jsonb_array_length(s.steps),
    'timer_ends_at', case when s.timer_step = s.step then s.timer_ends_at end,
    'timer_left_s', case when s.timer_step = s.step then s.timer_left_s end,
    'server_now', now(), 'started_at', s.started_at, 'ends_at', s.started_at + interval '2 hours',
    'finished_at', private.date_finished_at(s),
    'me_ready', s.ready ? p_user::text,
    'partner_ready', exists (select 1 from jsonb_object_keys(s.ready) r(k) where r.k <> p_user::text),
    'saved', s.saved_at is not null)
$$;

create or replace function private.date_changed(p_couple uuid, p_data jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  select private.broadcast(p_couple, 'dates_updated', p_data)
$$;

create or replace function private.date_close(p_id uuid, p_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.date_sessions;
begin
  update public.date_sessions set finished_at = p_at, timer_step = null, timer_ends_at = null, timer_left_s = null
   where id = p_id and started_at is not null and finished_at is null returning * into s;
  if s.id is null then return; end if;
  if s.step >= 1 then delete from public.date_prep where couple_id = s.couple_id and kit_id = s.kit_id; end if;
  perform private.date_changed(s.couple_id, jsonb_build_object('date_id', s.id));
end $$;

-- stamps what time has already decided, so it never blocks the one-planned / one-live indexes
create or replace function private.date_sweep(p_couple uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id, started_at from public.date_sessions
            where couple_id = p_couple and started_at <= now() - interval '2 hours' and finished_at is null loop
    perform private.date_close(r.id, r.started_at + interval '2 hours');
  end loop;
  update public.date_sessions set cancelled_at = now()
   where couple_id = p_couple and started_at is null and cancelled_at is null
     and planned_at < now() - interval '2 hours';
end $$;

-- the caller's couple's date that has been started; locked
create or replace function private.date_started_for(p_id uuid, p_couple uuid)
returns public.date_sessions language plpgsql security definer set search_path = '' as $$
declare s public.date_sessions;
begin
  select * into s from public.date_sessions
   where id = p_id and couple_id = p_couple and started_at is not null for update;
  if not found then perform private.err('NOT_FOUND'); end if;
  return s;
end $$;

-- "planned / moved / cancelled": at most 10 a day to one person, then nothing
create or replace function private.date_notify_planned(p_to uuid, p_actor uuid, p_couple uuid, p_id uuid, p_what text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if (select count(*) from public.notification_outbox o where o.recipient_id = p_to
        and o.kind = 'date_planned' and o.created_at > now() - interval '24 hours') >= 10 then return; end if;
  v_name := private.display_name_of(p_actor);
  perform private.notify_user(p_to, 'date_planned', v_name, v_name || ' ' || p_what,
    jsonb_build_object('couple_id', p_couple, 'date_id', p_id), 'date:' || p_couple::text);
end $$;

-- ---------------------------------------------------------------- RPCs: library
create or replace function public.get_date_nights()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_pro boolean; v_planned public.date_sessions;
  v_live public.date_sessions; v_save public.date_sessions;
begin
  select o_couple into v_couple from private.require_pair(uid);
  v_pro := private.is_couple_premium(v_couple);
  select * into v_planned from public.date_sessions
   where couple_id = v_couple and started_at is null and cancelled_at is null and finished_at is null
     and planned_at >= now() - interval '2 hours';
  select * into v_live from public.date_sessions
   where couple_id = v_couple and finished_at is null and started_at > now() - interval '2 hours';
  -- the same dates date_save accepts
  select * into v_save from public.date_sessions s
   where s.couple_id = v_couple and s.started_at is not null and s.step >= 1 and s.saved_at is null
     and private.date_finished_at(s) >= now() - interval '24 hours'
   order by private.date_finished_at(s) desc, s.created_at desc limit 1;
  return jsonb_build_object(
    'to_save', case when v_save.id is not null then jsonb_build_object(
        'id', v_save.id, 'title', v_save.title, 'finished_at', private.date_finished_at(v_save)) end,
    'pro', v_pro,
    'can_plan_free', not v_pro and not private.date_free_used(v_couple),
    'kits', coalesce((select jsonb_agg(private.date_kit_json(k, v_couple, uid) order by k.position, k.created_at)
                        from public.date_kits k
                       where k.published_at is not null and (k.couple_id is null or k.couple_id = v_couple)), '[]'::jsonb),
    'planned', case when v_planned.id is not null then private.date_planned_json(v_planned) end,
    'live', case when v_live.id is not null then private.date_session_json(v_live, uid) end,
    'swipe_left', (select count(*)::int from public.date_kits k
                    where k.published_at is not null and (k.couple_id is null or k.couple_id = v_couple)
                      and not exists (select 1 from public.date_kit_likes l
                                       where l.couple_id = v_couple and l.user_id = uid and l.kit_id = k.id)),
    'together', exists (select 1 from public.visits v where v.couple_id = v_couple
                         and v.status in ('thinking','booked') and v.arrive_at <= now()
                         and (v.leave_at is null or v.leave_at > now())));
end $$;

create or replace function public.get_date_kit(p_kit uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; k public.date_kits; v_n int;
  v_mine int[]; v_theirs int[]; v_playable boolean;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  k := private.date_kit_for(p_kit, v_couple);
  v_n := jsonb_array_length(k.prep);
  v_playable := k.is_free or private.is_couple_premium(v_couple);
  select done into v_mine from public.date_prep where couple_id = v_couple and user_id = uid and kit_id = k.id;
  select done into v_theirs from public.date_prep where couple_id = v_couple and user_id = v_partner and kit_id = k.id;
  return private.date_kit_json(k, v_couple, uid) || jsonb_build_object(
    'prep', k.prep,
    'my_done', to_jsonb(coalesce(v_mine, '{}'::int[])),
    'partner_ready', v_n > 0 and coalesce(v_theirs @> array(select generate_series(0, v_n - 1)), false),
    'step_titles', (select jsonb_agg(e.s->>'title' order by e.n)
                      from jsonb_array_elements(k.steps) with ordinality e(s, n)),
    'steps', case when v_playable then k.steps end);
end $$;

-- p_index counts from 0
create or replace function public.date_prep_set(p_kit uuid, p_index int, p_done boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; k public.date_kits; v_old int[]; v_new int[]; v_n int;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  k := private.date_kit_for(p_kit, v_couple);
  v_n := jsonb_array_length(k.prep);
  if p_index is null or p_done is null or p_index < 0 or p_index >= v_n then perform private.err('INVALID_ARGS'); end if;
  select done into v_old from public.date_prep where couple_id = v_couple and user_id = uid and kit_id = k.id;
  v_old := coalesce(v_old, '{}'::int[]);
  v_new := array(select distinct x from unnest(v_old || p_index) x
                  where x < v_n and (p_done or x <> p_index) order by x);
  insert into public.date_prep (couple_id, user_id, kit_id, done) values (v_couple, uid, k.id, v_new)
  on conflict (couple_id, user_id, kit_id) do update set done = excluded.done, updated_at = now();
  if cardinality(v_new) = v_n and cardinality(v_old) < v_n then
    perform private.date_changed(v_couple, jsonb_build_object('kit_id', k.id));
  end if;
  return public.get_date_kit(k.id);
end $$;

create or replace function public.date_kit_like(p_kit uuid, p_liked boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; k public.date_kits; m public.date_kit_matches;
  v_match boolean; v_new boolean := false;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  k := private.date_kit_for(p_kit, v_couple);
  if p_liked is null then
    delete from public.date_kit_likes where couple_id = v_couple and user_id = uid and kit_id = k.id;
  else
    insert into public.date_kit_likes (couple_id, user_id, kit_id, liked) values (v_couple, uid, k.id, p_liked)
    on conflict (couple_id, user_id, kit_id) do update set liked = excluded.liked, updated_at = now();
  end if;
  v_match := coalesce(p_liked, false) and exists (select 1 from public.date_kit_likes
     where couple_id = v_couple and user_id = v_partner and kit_id = k.id and liked);
  select * into m from public.date_kit_matches where couple_id = v_couple and kit_id = k.id;
  if v_match then
    if m.matched_at is null then
      v_new := true;
      insert into public.date_kit_matches (couple_id, kit_id, matched_at, notified_at)
      values (v_couple, k.id, now(), now())
      on conflict (couple_id, kit_id) do update set matched_at = now(),
         notified_at = coalesce(date_kit_matches.notified_at, now());
      if m.notified_at is null then
        perform private.notify_user(v_partner, 'date_match', 'It''s a match', 'You both liked: ' || k.title,
          jsonb_build_object('couple_id', v_couple, 'kit_id', k.id), 'match');
      end if;
      perform private.date_changed(v_couple, jsonb_build_object('kit_id', k.id));
    end if;
  elsif m.matched_at is not null then
    update public.date_kit_matches set matched_at = null where couple_id = v_couple and kit_id = k.id; -- quietly
  end if;
  return jsonb_build_object('matched', v_match, 'new_match', v_new);
end $$;

create or replace function public.date_pick_for_us()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_pro boolean; v_last uuid; v_kit uuid; v_matched boolean;
begin
  select o_couple into v_couple from private.require_pair(uid);
  v_pro := private.is_couple_premium(v_couple);
  select kit_id into v_last from public.date_sessions
   where couple_id = v_couple and started_at is not null and step >= 1 and kit_id is not null
   order by started_at desc limit 1;
  select c.id, c.matched into v_kit, v_matched from (
    select k.id, exists (select 1 from public.date_kit_matches m
                          where m.couple_id = v_couple and m.kit_id = k.id and m.matched_at is not null) as matched
      from public.date_kits k
     where k.published_at is not null and (k.couple_id is null or k.couple_id = v_couple) and (k.is_free or v_pro)) c
   -- a match first; within that, not the last one done when there is a choice
   order by c.matched desc, (c.id is not distinct from v_last), random()
   limit 1;
  if v_kit is null then perform private.err('NOT_FOUND'); end if;
  return jsonb_build_object('kit_id', v_kit, 'matched', v_matched);
end $$;

-- ---------------------------------------------------------------- RPCs: planning
create or replace function public.date_plan(p_id uuid, p_kit uuid, p_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; s public.date_sessions; k public.date_kits;
  v_new boolean; v_free boolean; v_moved boolean;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  perform private.date_sweep(v_couple);
  if p_id is null or p_kit is null or p_at is null then perform private.err('INVALID_ARGS'); end if;
  select * into s from public.date_sessions where id = p_id for update;
  v_new := not found;
  if not v_new then
    if s.couple_id <> v_couple or s.cancelled_at is not null then perform private.err('NOT_FOUND'); end if;
    if s.started_at is not null or (s.kit_id = p_kit and s.planned_at = p_at) then
      return private.date_planned_json(s); -- replay
    end if;
  end if;
  k := private.date_kit_for(p_kit, v_couple);
  if not (p_at >= now() + interval '5 minutes' and p_at <= now() + interval '90 days') then
    perform private.err('INVALID_ARGS');
  end if;
  if v_new and exists (select 1 from public.date_sessions where couple_id = v_couple and started_at is null
                        and cancelled_at is null and finished_at is null) then
    perform private.err('DATE_EXISTS');
  end if;
  if private.is_couple_premium(v_couple) then
    v_free := coalesce(s.free_plan, false);
  elsif k.is_free and (coalesce(s.free_plan, false) or not private.date_free_used(v_couple)) then
    v_free := true;
  else
    perform private.require_pro(v_couple, 'date_nights');
  end if;
  if v_new then
    insert into public.date_sessions (id, couple_id, kit_id, title, minutes, created_by, planned_at, set_at, free_plan)
    values (p_id, v_couple, k.id, k.title, k.minutes, uid, p_at, now(), v_free) returning * into s;
    perform private.date_notify_planned(v_partner, uid, v_couple, p_id, 'planned a date night');
  else
    v_moved := s.planned_at is distinct from p_at;
    update public.date_sessions set kit_id = k.id, title = k.title, minutes = k.minutes, planned_at = p_at,
           set_at = now(), free_plan = v_free, free_used = free_used or hour_reminded_at is not null,
           day_reminded_at = null, hour_reminded_at = null
     where id = p_id returning * into s;
    perform private.date_notify_planned(v_partner, uid, v_couple, p_id,
      case when v_moved then 'moved your date night' else 'changed your date night' end);
  end if;
  perform private.date_changed(v_couple, jsonb_build_object('date_id', p_id));
  return private.date_planned_json(s);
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
    perform private.date_notify_planned(v_partner, uid, v_couple, p_id, 'cancelled your date night');
    perform private.date_changed(v_couple, jsonb_build_object('date_id', p_id));
  end if;
  return '{}'::jsonb;
end $$;

-- ---------------------------------------------------------------- RPCs: the date itself
create or replace function public.date_start(p_id uuid, p_kit uuid, p_wait boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; s public.date_sessions;
  v_live public.date_sessions; k public.date_kits; v_new boolean; v_step int; v_name text; v_data jsonb;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  perform private.date_sweep(v_couple);
  if p_id is null then perform private.err('INVALID_ARGS'); end if;
  select * into s from public.date_sessions where id = p_id for update;
  v_new := not found;
  if not v_new then
    if s.couple_id <> v_couple or s.cancelled_at is not null then perform private.err('NOT_FOUND'); end if;
    if s.finished_at is not null then
      return private.date_session_json(s, uid) || jsonb_build_object('joined', false);
    end if;
  end if;
  select * into v_live from public.date_sessions
   where couple_id = v_couple and started_at is not null and finished_at is null for update;
  if found then
    return private.date_session_json(v_live, uid)
        || jsonb_build_object('joined', v_live.id <> p_id or v_live.started_by is distinct from uid);
  end if;
  if coalesce(p_kit, s.kit_id) is null then perform private.err('INVALID_ARGS'); end if;
  k := private.date_kit_for(coalesce(p_kit, s.kit_id), v_couple);
  if not k.is_free then perform private.require_pro(v_couple, 'date_nights'); end if;
  v_step := case when coalesce(p_wait, false) then 0 else 1 end;
  if v_new then
    insert into public.date_sessions (id, couple_id, kit_id, title, minutes, steps, created_by, started_at,
                                      started_by, step, step_by, step_at)
    values (p_id, v_couple, k.id, k.title, k.minutes, k.steps, uid, now(), uid, v_step, uid, now())
    returning * into s;
  else
    update public.date_sessions set kit_id = k.id, title = k.title, minutes = k.minutes, steps = k.steps,
           started_at = now(), started_by = uid, step = v_step, step_by = uid, step_at = now()
     where id = p_id returning * into s;
  end if;
  v_name := private.display_name_of(uid);
  v_data := jsonb_build_object('couple_id', v_couple, 'date_id', p_id);
  if private.is_asleep(v_partner) then
    -- a morning "it started" is useless: silent, and no digest
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    values (v_partner, 'date_started', v_data, true, 'date:' || v_couple::text);
  else
    perform private.notify_user(v_partner, 'date_started', v_name, v_name || ' started your date night',
      v_data, 'date:' || v_couple::text);
  end if;
  perform private.date_changed(v_couple, jsonb_build_object('date_id', p_id));
  return private.date_session_json(s, uid) || jsonb_build_object('joined', false);
end $$;

create or replace function public.get_date_session(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; s public.date_sessions;
begin
  select o_couple into v_couple from private.require_pair(uid);
  select * into s from public.date_sessions where id = p_id and couple_id = v_couple and started_at is not null;
  if not found then perform private.err('NOT_FOUND'); end if;
  return private.date_session_json(s, uid);
end $$;

create or replace function public.date_ready(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; s public.date_sessions;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  s := private.date_started_for(p_id, v_couple);
  if private.date_finished_at(s) is null and not s.ready ? uid::text then
    update public.date_sessions set ready = ready || jsonb_build_object(uid::text, now()) where id = p_id
    returning * into s;
    if s.step = 0 and s.ready ? v_partner::text then
      update public.date_sessions set step = 1, step_by = uid, step_at = now() where id = p_id returning * into s;
    end if;
    perform private.date_changed(v_couple, jsonb_build_object('date_id', p_id));
  end if;
  return private.date_session_json(s, uid);
end $$;

create or replace function public.date_begin(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; s public.date_sessions;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  s := private.date_started_for(p_id, v_couple);
  if private.date_finished_at(s) is null and s.step = 0 then
    update public.date_sessions set step = 1, step_by = uid, step_at = now() where id = p_id returning * into s;
    perform private.date_changed(v_couple, jsonb_build_object('date_id', p_id));
  end if;
  return private.date_session_json(s, uid);
end $$;

create or replace function public.date_step(p_id uuid, p_from int, p_to int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; s public.date_sessions;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  s := private.date_started_for(p_id, v_couple);
  if p_from is null or p_to is null or p_from < 0 or p_to < 1 or abs(p_to::bigint - p_from) <> 1 then
    perform private.err('INVALID_ARGS');
  end if;
  -- two taps at once: the second one no longer matches and changes nothing
  if private.date_finished_at(s) is null and s.step = p_from then
    if p_to > jsonb_array_length(s.steps) then
      perform private.date_close(p_id, now());
      select * into s from public.date_sessions where id = p_id;
    else
      update public.date_sessions set step = p_to, step_by = uid, step_at = now(),
             timer_step = null, timer_ends_at = null, timer_left_s = null
       where id = p_id returning * into s;
      perform private.date_changed(v_couple, jsonb_build_object('date_id', p_id));
    end if;
  end if;
  return private.date_session_json(s, uid);
end $$;

create or replace function public.date_timer(p_id uuid, p_step int, p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; s public.date_sessions; v_step jsonb;
  v_ends timestamptz; v_left int; v_here boolean;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  s := private.date_started_for(p_id, v_couple);
  if p_step is null or p_action is null or p_action not in ('start','pause','reset') then
    perform private.err('INVALID_ARGS');
  end if;
  if private.date_finished_at(s) is not null or s.step <> p_step then return private.date_session_json(s, uid); end if;
  v_step := s.steps -> (p_step - 1);
  if p_step < 1 or v_step->>'kind' is distinct from 'timer' then perform private.err('INVALID_ARGS'); end if;
  v_here := s.timer_step is not distinct from p_step;
  v_ends := case when v_here then s.timer_ends_at end;
  v_left := case when v_here then s.timer_left_s end;
  if p_action = 'start' then
    if v_ends > now() then return private.date_session_json(s, uid); end if;
    v_ends := now() + make_interval(secs => coalesce(v_left, (v_step->>'seconds')::int));
    v_left := null;
  elsif p_action = 'pause' then
    if v_ends is null then return private.date_session_json(s, uid); end if;
    v_left := greatest(0, ceil(extract(epoch from v_ends - now())))::int;
    v_ends := null;
  else
    if v_ends is null and v_left is null then return private.date_session_json(s, uid); end if;
    v_ends := null; v_left := null;
  end if;
  update public.date_sessions set timer_step = p_step, timer_ends_at = v_ends, timer_left_s = v_left
   where id = p_id returning * into s;
  perform private.date_changed(v_couple, jsonb_build_object('date_id', p_id));
  return private.date_session_json(s, uid);
end $$;

create or replace function public.date_finish(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; s public.date_sessions;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  perform private.date_sweep(v_couple);
  s := private.date_started_for(p_id, v_couple);
  if s.finished_at is null then
    perform private.date_close(p_id, now());
    select * into s from public.date_sessions where id = p_id;
  end if;
  return private.date_session_json(s, uid);
end $$;

-- ---------------------------------------------------------------- RPCs: keeping it
create or replace function public.date_save(p_id uuid, p_memory_id uuid, p_caption text, p_storage_path text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; s public.date_sessions; v_caption text; v_tz text;
  v_other uuid;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  perform private.date_sweep(v_couple);
  s := private.date_started_for(p_id, v_couple);
  if s.step = 0 then perform private.err('NOT_FOUND'); end if;
  if s.saved_at is not null then
    return jsonb_build_object('id', s.id, 'memory_id', s.memory_id, 'saved', true);
  end if;
  if s.finished_at < now() - interval '24 hours' then perform private.err('NOT_FOUND'); end if;
  if p_memory_id is null then perform private.err('INVALID_ARGS'); end if;
  select couple_id into v_other from public.memories where id = p_memory_id;
  if found then
    perform private.err(case when v_other = v_couple then 'INVALID_ARGS' else 'NOT_FOUND' end);
  end if;
  v_caption := private.visit_text(p_caption, 280, false); -- same cap as edit_memory
  if p_storage_path is not null then
    if p_storage_path !~ ('^' || v_couple::text || '/' || uid::text || '/[^/]+$')
       or position('..' in p_storage_path) > 0 or char_length(p_storage_path) > 300 then
      perform private.err('INVALID_ARGS');
    end if;
    if not exists (select 1 from storage.objects where bucket_id = 'memories' and name = p_storage_path) then
      perform private.err('PHOTO_NOT_FOUND');
    end if;
  end if;
  select anchor_timezone into v_tz from public.couples where id = v_couple;
  insert into public.memories (id, couple_id, user_id, kind, storage_path, caption, milestone_date)
  values (p_memory_id, v_couple, uid,
          (case when p_storage_path is null then 'milestone' else 'photo' end)::public.memory_kind,
          p_storage_path, coalesce(v_caption, case when p_storage_path is null then s.title end),
          (s.started_at at time zone coalesce(v_tz, 'UTC'))::date);
  update public.date_sessions set memory_id = p_memory_id, saved_at = now() where id = p_id;
  perform private.date_changed(v_couple, jsonb_build_object('date_id', p_id));
  return jsonb_build_object('id', s.id, 'memory_id', p_memory_id, 'saved', true);
end $$;

-- a couple without Pro may upload the one photo of a date: own folder, a date of the last day without a
-- memory, and only a few files since it began (room for retries)
create or replace function private.date_photo_allowed(p_couple uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_couple = (select private.get_my_couple_id())
     and exists (
       select 1 from public.date_sessions s
        where s.couple_id = p_couple and s.started_at is not null and s.step >= 1 and s.saved_at is null
          and coalesce(s.finished_at, s.started_at + interval '2 hours') > now() - interval '24 hours'
          and (select count(*) from storage.objects o
                where o.bucket_id = 'memories' and o.created_at >= s.started_at
                  and o.name like p_couple::text || '/' || (select auth.uid())::text || '/%'
                  and o.name not like p_couple::text || '/' || (select auth.uid())::text || '/%/%') < 3)
$$;

create policy memories_obj_insert_date on storage.objects for insert to authenticated
  with check (bucket_id = 'memories'
         and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
         and (storage.foldername(name))[2] = (select auth.uid())::text
         and array_length(storage.foldername(name), 1) = 2
         and lower(name) ~ '\.(jpg|jpeg|png|webp|heic)$'
         and private.date_photo_allowed((select private.get_my_couple_id())));

create or replace function public.get_past_dates()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_count int;
begin
  select o_couple into v_couple from private.require_pair(uid);
  select count(*) into v_count from public.date_sessions s
   where s.couple_id = v_couple and s.started_at is not null and s.step >= 1 and private.date_finished_at(s) is not null;
  if not private.is_couple_premium(v_couple) then
    return jsonb_build_object('dates', '[]'::jsonb, 'count', v_count);
  end if;
  return jsonb_build_object('count', v_count, 'dates', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', s.id, 'kit_id', s.kit_id, 'title', s.title, 'started_at', s.started_at,
             'caption', m.caption, 'storage_path', m.storage_path, 'playable', s.kit_id is not null)
           order by s.started_at desc)
      from (select * from public.date_sessions x
             where x.couple_id = v_couple and x.started_at is not null and x.step >= 1 and private.date_finished_at(x) is not null
             order by x.started_at desc limit 200) s
      left join public.memories m on m.id = s.memory_id), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- RPCs: the couple's own dates
create or replace function public.date_kit_save(p_id uuid, p_title text, p_steps jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; k public.date_kits; v_title text; v_steps jsonb;
  v_minutes int; v_new boolean;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  if p_id is null then perform private.err('INVALID_ARGS'); end if;
  select * into k from public.date_kits where id = p_id for update;
  v_new := not found;
  if not v_new and k.couple_id is distinct from v_couple then perform private.err('NOT_FOUND'); end if;
  perform private.require_pro(v_couple, 'date_nights');
  v_title := private.visit_text(p_title, 80);
  if v_title is null or not private.date_steps_ok(p_steps, true) then perform private.err('INVALID_ARGS'); end if;
  select jsonb_agg(jsonb_build_object(
           'title', btrim(e.s->>'title', E' \t\r\n'), 'body', btrim(coalesce(e.s->>'body', ''), E' \t\r\n'),
           'kind', e.s->>'kind', 'seconds', (e.s->>'seconds')::int, 'feature', null, 'first', e.s->>'first') order by e.n),
         least(180, greatest(30, ceil(coalesce(sum((e.s->>'seconds')::int), 0) / 300.0)::int * 5))
    into v_steps, v_minutes
    from jsonb_array_elements(p_steps) with ordinality e(s, n);
  if v_new then
    if (select count(*) from public.date_kits where couple_id = v_couple) >= 50 then
      perform private.err('LIMIT_REACHED');
    end if;
    -- do, timer and question steps all work in the same room
    insert into public.date_kits (id, couple_id, created_by, title, minutes, works_together, steps)
    values (p_id, v_couple, uid, v_title, v_minutes, true, v_steps) returning * into k;
  elsif (k.title, k.steps) is distinct from (v_title, v_steps) then
    update public.date_kits set title = v_title, steps = v_steps, minutes = v_minutes, updated_at = now()
     where id = p_id returning * into k;
    update public.date_sessions set title = v_title, minutes = v_minutes
     where kit_id = p_id and started_at is null and cancelled_at is null;
  else
    return public.get_date_kit(p_id); -- replay
  end if;
  perform private.date_changed(v_couple, jsonb_build_object('kit_id', p_id));
  return public.get_date_kit(p_id);
end $$;

create or replace function public.date_kit_delete(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; k public.date_kits;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  perform private.date_sweep(v_couple);
  if p_id is null then perform private.err('INVALID_ARGS'); end if;
  select * into k from public.date_kits where id = p_id for update;
  if not found then return '{}'::jsonb; end if;
  if k.couple_id is distinct from v_couple then perform private.err('NOT_FOUND'); end if;
  if exists (select 1 from public.date_sessions where couple_id = v_couple and kit_id = p_id
              and started_at is not null and finished_at is null) then
    perform private.err('DATE_LIVE');
  end if;
  update public.date_sessions set cancelled_at = now()
   where couple_id = v_couple and kit_id = p_id and started_at is null and cancelled_at is null;
  delete from public.date_kits where id = p_id;
  perform private.date_changed(v_couple, jsonb_build_object('kit_id', p_id));
  return '{}'::jsonb;
end $$;

-- ---------------------------------------------------------------- RPCs: bucket list
create or replace function private.bucket_wish_json(w public.vault_items, p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', w.id, 'title', w.title, 'by_me', w.created_by = p_user, 'done', w.done,
    'on_visit', exists (select 1 from public.visit_items i join public.visits v on v.id = i.visit_id
                         where i.wish_id = w.id and v.couple_id = w.couple_id and v.status in ('thinking','booked')))
$$;

create or replace function private.bucket_wish_for(p_id uuid, p_couple uuid)
returns public.vault_items language plpgsql security definer set search_path = '' as $$
declare w public.vault_items;
begin
  select * into w from public.vault_items where id = p_id and couple_id = p_couple and kind = 'bucket' for update;
  if not found then perform private.err('NOT_FOUND'); end if;
  return w;
end $$;

create or replace function public.get_bucket()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid;
begin
  select o_couple into v_couple from private.require_pair(uid);
  return jsonb_build_object(
    'pro', private.is_couple_premium(v_couple),
    'wishes', coalesce((select jsonb_agg(private.bucket_wish_json(w, uid) order by w.done, w.created_at desc, w.id)
                          from public.vault_items w where w.couple_id = v_couple and w.kind = 'bucket'), '[]'::jsonb));
end $$;

create or replace function public.bucket_add(p_id uuid, p_title text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; w public.vault_items; v_title text;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  if p_id is null then perform private.err('INVALID_ARGS'); end if;
  if exists (select 1 from public.vault_items where id = p_id) then
    return private.bucket_wish_json(private.bucket_wish_for(p_id, v_couple), uid); -- replay
  end if;
  perform private.require_pro(v_couple, 'date_nights');
  v_title := private.visit_text(p_title, 120);
  if v_title is null then perform private.err('INVALID_ARGS'); end if;
  if (select count(*) from public.vault_items where couple_id = v_couple and kind = 'bucket') >= 500 then
    perform private.err('LIMIT_REACHED');
  end if;
  insert into public.vault_items (id, couple_id, created_by, kind, title)
  values (p_id, v_couple, uid, 'bucket', v_title) returning * into w;
  perform private.date_changed(v_couple);
  return private.bucket_wish_json(w, uid);
end $$;

create or replace function public.bucket_done(p_id uuid, p_done boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; w public.vault_items;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  w := private.bucket_wish_for(p_id, v_couple);
  if p_done is null then perform private.err('INVALID_ARGS'); end if;
  if w.done <> p_done then
    update public.vault_items set done = p_done where id = p_id;
    -- a hand tick or untick takes over from the idea that ticked it
    update public.visit_items set wish_ticked = false where wish_id = p_id and wish_ticked;
    perform private.date_changed(v_couple);
  end if;
  return public.get_bucket();
end $$;

create or replace function public.bucket_remove(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  if exists (select 1 from public.vault_items where id = p_id) then
    perform private.bucket_wish_for(p_id, v_couple);
    update public.visit_items set wish_ticked = false where wish_id = p_id and wish_ticked;
    delete from public.vault_items where id = p_id;
    perform private.date_changed(v_couple);
  end if;
  return public.get_bucket();
end $$;

-- ---------------------------------------------------------------- visit ideas
create or replace function private.visit_item_json(i public.visit_items)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(i) || jsonb_build_object(
    'wish_title', (select title from public.vault_items where id = i.wish_id),
    'kit_title', (select title from public.date_kits where id = i.kit_id))
$$;

create or replace function public.visit_item_link(p_item uuid, p_wish uuid, p_kit uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; i public.visit_items; k public.date_kits;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  i := private.visit_item_for(p_item, v_couple, uid);
  if i.kind <> 'idea' or not exists (select 1 from public.visits where id = i.visit_id
                                      and status in ('thinking','booked')) then
    perform private.err('NOT_FOUND');
  end if;
  if (p_wish is not null and p_wish is distinct from i.wish_id)
     or (p_kit is not null and p_kit is distinct from i.kit_id) then
    perform private.require_pro(v_couple, 'date_nights');
  end if;
  if p_wish is not null and p_wish is distinct from i.wish_id then perform private.bucket_wish_for(p_wish, v_couple); end if;
  if p_kit is not null and p_kit is distinct from i.kit_id then
    k := private.date_kit_for(p_kit, v_couple);
    if not k.works_together then perform private.err('INVALID_ARGS'); end if;
  end if;
  if (i.wish_id, i.kit_id) is distinct from (p_wish, p_kit) then
    update public.visit_items set wish_id = p_wish, kit_id = p_kit,
           wish_ticked = wish_ticked and wish_id is not distinct from p_wish
     where id = p_item returning * into i;
    perform private.visit_item_changed(i);
    perform private.date_changed(v_couple);
  end if;
  return private.visit_item_json(i);
end $$;

create or replace function public.bucket_to_visit(p_item_id uuid, p_wish uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; i public.visit_items; v public.visits; w public.vault_items;
  v_n int; v_pos int;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  if p_item_id is null or p_wish is null then perform private.err('INVALID_ARGS'); end if;
  select * into i from public.visit_items where id = p_item_id;
  if found then
    if i.couple_id <> v_couple then perform private.err('NOT_FOUND'); end if;
    return private.visit_item_json(private.visit_item_for(p_item_id, v_couple, uid)); -- replay
  end if;
  perform private.require_pro(v_couple, 'date_nights');
  w := private.bucket_wish_for(p_wish, v_couple);
  select * into v from public.visits where couple_id = v_couple and status in ('thinking','booked') for update;
  if not found then perform private.err('NO_VISIT'); end if;
  select * into i from public.visit_items where visit_id = v.id and kind = 'idea' and wish_id = p_wish
   order by created_at limit 1;
  if found then return private.visit_item_json(i); end if;
  select count(*), least(coalesce(max(position), 0) + 1, 1000000) into v_n, v_pos from public.visit_items
   where visit_id = v.id and kind = 'idea';
  if v_n >= 500 then perform private.err('LIMIT_REACHED'); end if;
  insert into public.visit_items (id, visit_id, couple_id, kind, created_by, body, position, wish_id)
  values (p_item_id, v.id, v_couple, 'idea', uid, btrim(left(w.title, 120)), v_pos, p_wish) returning * into i;
  perform private.visit_item_changed(i);
  perform private.date_changed(v_couple);
  return private.visit_item_json(i);
end $$;

-- from 0047, plus the linked wish
create or replace function public.visit_item_toggle(p_id uuid, p_done boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; i public.visit_items;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  i := private.visit_item_for(p_id, v_couple, uid);
  if p_done is null then perform private.err('INVALID_ARGS'); end if;
  if i.done = p_done then return; end if;
  update public.visit_items set done = p_done where id = p_id;
  if p_done and i.wish_id is not null then
    update public.vault_items set done = true
     where id = i.wish_id and couple_id = v_couple and kind = 'bucket' and not done;
    if found then
      update public.visit_items set wish_ticked = true where id = p_id;
      perform private.date_changed(v_couple);
    end if;
  elsif not p_done and i.wish_ticked then
    update public.vault_items set done = false where id = i.wish_id and couple_id = v_couple and kind = 'bucket';
    update public.visit_items set wish_ticked = false where id = p_id;
    perform private.date_changed(v_couple);
  end if;
  perform private.visit_item_changed(i);
end $$;

-- from 0047, items carry their linked wish and date
create or replace function public.get_visit()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v public.visits; v_last public.visits;
begin
  select o_couple into v_couple from private.require_pair(uid);
  select * into v from public.visits where couple_id = v_couple and status in ('thinking','booked');
  select * into v_last from public.visits where couple_id = v_couple and status = 'done'
   order by arrive_at desc limit 1;
  return jsonb_build_object(
    'visit', case when v.id is not null then to_jsonb(v) end,
    -- a partner's private packing list never leaves the server
    'items', coalesce((select jsonb_agg(private.visit_item_json(i) order by i.position, i.created_at) from public.visit_items i
                        where i.visit_id = v.id and (i.kind <> 'pack' or i.owner_id = uid)), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(to_jsonb(d) order by d.day) from public.visit_days d
                       where d.visit_id = v.id), '[]'::jsonb),
    'last_visit', case when v_last.id is not null then to_jsonb(v_last) end,
    'soft_landing_until', private.soft_landing_until(v_couple));
end $$;

-- ---------------------------------------------------------------- account deletion (from 0047, plus date nights)
create or replace function public.svc_delete_user_content(p_user_id uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare v_paths text[];
begin
  select coalesce(array_agg(distinct p), '{}') into v_paths from (
    -- memories.storage_path and profiles.avatar_path are client-writable, so they are NOT used here;
    -- the storage.objects folder match below already covers the user's own files
    select pr.bucket || '/' || pr.name as p from (
      select o.bucket_id as bucket, o.name from storage.objects o
      where (o.bucket_id = 'memories' and (storage.foldername(o.name))[2] = p_user_id::text)
         or (o.bucket_id in ('voices', 'doodles') and (storage.foldername(o.name))[2] = p_user_id::text)
         or (o.bucket_id = 'avatars' and (storage.foldername(o.name))[1] = p_user_id::text)) pr
    union all
    select 'voices/' || v.storage_path from public.morning_voices v where v.sender_id = p_user_id
    union all
    select 'doodles/' || d.photo_path from public.doodles d
      where d.sender_id = p_user_id and d.photo_path is not null
  ) s;
  perform private.unpair_user(p_user_id);
  delete from public.vibe_checkins    where user_id = p_user_id;
  delete from public.prompt_responses where user_id = p_user_id;
  delete from public.date_swipes      where user_id = p_user_id;
  delete from public.vault_items      where created_by = p_user_id;
  delete from public.memories         where user_id = p_user_id;
  delete from public.morning_voices   where sender_id = p_user_id;
  delete from public.doodles          where sender_id = p_user_id;
  delete from public.wish_items       where owner_id = p_user_id;
  delete from public.likes_profile    where user_id = p_user_id;
  delete from public.user_missions    where user_id = p_user_id;
  delete from public.visit_items        where owner_id = p_user_id or created_by = p_user_id;
  delete from public.visit_fund_entries where user_id = p_user_id;
  delete from public.date_kit_likes   where user_id = p_user_id;
  delete from public.date_prep        where user_id = p_user_id;
  -- own dates go; past dates keep their copy, a plan that used one is cancelled
  update public.date_sessions set cancelled_at = now()
   where started_at is null and cancelled_at is null
     and kit_id in (select id from public.date_kits where created_by = p_user_id);
  delete from public.date_kits        where created_by = p_user_id;
  delete from public.push_tokens      where user_id = p_user_id;
  update public.profiles set avatar_path = null where id = p_user_id;
  return v_paths;
end $$;

-- ---------------------------------------------------------------- cron
create or replace function private.date_tick()
returns void language plpgsql security definer set search_path = '' as $$
declare r public.date_sessions; m record; v_time text;
begin
  for r in
    select s.* from public.date_sessions s join public.couples c on c.id = s.couple_id and c.status = 'active'
     where s.finished_at is null and s.cancelled_at is null
       and ((s.started_at is not null and s.started_at <= now() - interval '2 hours')
         or (s.started_at is null and s.planned_at <= now() + interval '24 hours'))
     for update of s skip locked
  loop
    begin
      if r.started_at is not null then
        perform private.date_close(r.id, r.started_at + interval '2 hours');
      elsif r.planned_at < now() - interval '2 hours' then
        update public.date_sessions set cancelled_at = now() where id = r.id;
        perform private.date_changed(r.couple_id, jsonb_build_object('date_id', r.id));
      elsif r.planned_at <= now() + interval '1 hour' then
        if r.hour_reminded_at is null then
          -- planned less than an hour ahead, or the moment has passed: stamp, send nothing
          if r.planned_at > now() and r.planned_at - r.set_at >= interval '1 hour' then
            for m in select cm.user_id, coalesce(p.timezone, 'UTC') as zone from public.couple_members cm
                       left join public.profiles p on p.id = cm.user_id
                      where cm.couple_id = r.couple_id and cm.left_at is null loop
              v_time := lower(to_char(r.planned_at at time zone m.zone, 'FMHH12:MI am'));
              perform private.notify_user(m.user_id, 'date_reminder', r.title || ' in an hour',
                v_time || ' your time. Time to get ready.',
                jsonb_build_object('couple_id', r.couple_id, 'date_id', r.id), 'date:' || r.couple_id::text);
            end loop;
          end if;
          update public.date_sessions set hour_reminded_at = now(), free_used = free_used or free_plan
           where id = r.id;
        end if;
      elsif r.day_reminded_at is null and r.planned_at - r.set_at > interval '24 hours' then
        for m in select cm.user_id from public.couple_members cm
                  where cm.couple_id = r.couple_id and cm.left_at is null loop
          perform private.notify_user(m.user_id, 'date_reminder', 'Tomorrow: ' || r.title,
            'Have a look at your Before list.',
            jsonb_build_object('couple_id', r.couple_id, 'date_id', r.id), 'date:' || r.couple_id::text);
        end loop;
        update public.date_sessions set day_reminded_at = now() where id = r.id;
      end if;
    exception when others then
      raise warning 'date-nights skipped %: %', r.id, sqlerrm; -- one bad row must not stop the others
    end;
  end loop;
end $$;

do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping date-nights registration';
    return;
  end if;
  begin
    execute 'select cron.unschedule(jobid) from cron.job where jobname=$1' using 'date-nights';
    execute 'select cron.schedule($1,$2,$3)'
      using 'date-nights','*/5 * * * *','select private.date_tick()';
  exception when others then
    raise exception 'date-nights cron registration failed: %',sqlerrm;
  end;
end $$;

-- ---------------------------------------------------------------- live presence on `date:{couple}` (like draw:)
create or replace function private.date_room_open(p_couple uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_couple = (select private.get_my_couple_id())
     and exists (select 1 from public.date_sessions where couple_id = p_couple and finished_at is null
                   and started_at > now() - interval '2 hours')
$$;

create policy "couple members date live (read)"
  on realtime.messages for select to authenticated
  using (
    extension in ('broadcast', 'presence')
    and (select realtime.topic()) = 'date:' || (select private.get_my_couple_id())::text
    and private.date_room_open((select private.get_my_couple_id()))
  );
create policy "couple members date live (write)"
  on realtime.messages for insert to authenticated
  with check (
    extension in ('broadcast', 'presence')
    and (select realtime.topic()) = 'date:' || (select private.get_my_couple_id())::text
    and private.date_room_open((select private.get_my_couple_id()))
  );

-- ---------------------------------------------------------------- grants
revoke all on function
  private.date_steps_ok(jsonb, boolean), private.date_prep_ok(jsonb), private.date_kit_for(uuid, uuid),
  private.date_kit_json(public.date_kits, uuid, uuid), private.date_free_used(uuid),
  private.date_finished_at(public.date_sessions), private.date_planned_json(public.date_sessions),
  private.date_session_json(public.date_sessions, uuid), private.date_changed(uuid, jsonb),
  private.date_close(uuid, timestamptz), private.date_sweep(uuid), private.date_started_for(uuid, uuid),
  private.date_notify_planned(uuid, uuid, uuid, uuid, text), private.date_photo_allowed(uuid),
  private.bucket_wish_json(public.vault_items, uuid), private.bucket_wish_for(uuid, uuid),
  private.visit_item_json(public.visit_items), private.date_tick(), private.date_room_open(uuid)
  from public, anon, authenticated;
-- used inside the storage and realtime policies
grant execute on function private.date_photo_allowed(uuid), private.date_room_open(uuid) to authenticated;

revoke all on function
  public.get_date_nights(), public.get_date_kit(uuid), public.date_prep_set(uuid, int, boolean),
  public.date_kit_like(uuid, boolean), public.date_pick_for_us(), public.date_plan(uuid, uuid, timestamptz),
  public.date_plan_cancel(uuid), public.date_start(uuid, uuid, boolean), public.get_date_session(uuid),
  public.date_ready(uuid), public.date_begin(uuid), public.date_step(uuid, int, int),
  public.date_timer(uuid, int, text), public.date_finish(uuid), public.date_save(uuid, uuid, text, text),
  public.get_past_dates(), public.date_kit_save(uuid, text, jsonb), public.date_kit_delete(uuid),
  public.get_bucket(), public.bucket_add(uuid, text), public.bucket_done(uuid, boolean), public.bucket_remove(uuid),
  public.visit_item_link(uuid, uuid, uuid), public.bucket_to_visit(uuid, uuid)
  from public, anon;
grant execute on function
  public.get_date_nights(), public.get_date_kit(uuid), public.date_prep_set(uuid, int, boolean),
  public.date_kit_like(uuid, boolean), public.date_pick_for_us(), public.date_plan(uuid, uuid, timestamptz),
  public.date_plan_cancel(uuid), public.date_start(uuid, uuid, boolean), public.get_date_session(uuid),
  public.date_ready(uuid), public.date_begin(uuid), public.date_step(uuid, int, int),
  public.date_timer(uuid, int, text), public.date_finish(uuid), public.date_save(uuid, uuid, text, text),
  public.get_past_dates(), public.date_kit_save(uuid, text, jsonb), public.date_kit_delete(uuid),
  public.get_bucket(), public.bucket_add(uuid, text), public.bucket_done(uuid, boolean), public.bucket_remove(uuid),
  public.visit_item_link(uuid, uuid, uuid), public.bucket_to_visit(uuid, uuid)
  to authenticated;
