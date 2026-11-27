-- v2 "Together" features 1-8: morning voice, good time to call, watch together, rituals,
-- secret missions, wishlist, fall asleep together (log), doodles.
-- All client writes go through SECURITY DEFINER RPCs (except wish_items, owner-scoped by RLS).
-- No streaks, decay or guilt (ADR-013). Everything is free tier.

-- ---------------------------------------------------------------- outbox kinds
alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('vibe','vibe_urgent','prompt_answered','date_match','memory_added','digest',
                  'entitlement_refresh','visit_live_activity',
                  'tap','heartbeat','tuck_in','letter_sent','letter_opened','weather_updated',
                  'hug','touch','game_round',
                  'voice','call_proposal','doodle','ritual'));

-- cargo reason 'ritual'
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.cargo_items'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%prompt_week%' loop
    execute format('alter table public.cargo_items drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.cargo_items add constraint cargo_items_reason_check
  check (reason in ('prompt_week','hearts_10','hold_hands','letter_opened','visit','ritual'));

-- ---------------------------------------------------------------- shared helpers
-- caller must be in an active couple with a partner; returns (couple, partner)
create or replace function private.require_pair(p_user uuid, out o_couple uuid, out o_partner uuid)
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null then perform private.err('UNAUTHENTICATED'); end if;
  o_couple := private.active_couple_of(p_user);
  if o_couple is not null then o_partner := private.partner_of(o_couple, p_user); end if;
  if o_partner is null then perform private.err('NOT_PAIRED'); end if;
end $$;

create or replace function private.display_name_of(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select display_name from public.profiles where id = p_user), 'Your partner')
$$;

-- marks today (couple anchor timezone) in the permanent day ledger
create or replace function private.mark_day(p_couple uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into private.interaction_days (couple_id, day)
  select p_couple, (now() at time zone c.anchor_timezone)::date
  from public.couples c where c.id = p_couple
  on conflict do nothing;
end $$;

-- ================================================================ 1. MORNING VOICE
create table public.morning_voices (
  id            uuid primary key,                 -- client-generated idempotency id
  couple_id     uuid not null references public.couples (id) on delete cascade,
  sender_id     uuid not null references auth.users (id) on delete cascade,
  recipient_id  uuid not null references auth.users (id) on delete cascade,
  storage_path  text not null check (char_length(storage_path) <= 300),
  duration_ms   int  not null check (duration_ms between 500 and 30000),
  deliver_after timestamptz not null,
  released_at   timestamptz,
  superseded_at timestamptz,
  played_at     timestamptz,
  created_at    timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create index morning_voices_couple_idx on public.morning_voices (couple_id, created_at desc);
create index morning_voices_due_idx on public.morning_voices (deliver_after)
  where released_at is null and superseded_at is null;
create unique index morning_voices_one_queued_per_sender on public.morning_voices (sender_id)
  where released_at is null and superseded_at is null;

-- ================================================================ 2. GOOD TIME TO CALL
create table public.call_proposals (
  id           uuid primary key,                  -- client-generated
  couple_id    uuid not null references public.couples (id) on delete cascade,
  proposer_id  uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  "at"         timestamptz not null,
  note         text check (note is null or char_length(note) <= 80),
  status       text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  created_at   timestamptz not null default now(),
  responded_at timestamptz,
  check (proposer_id <> recipient_id)
);
create index call_proposals_couple_idx on public.call_proposals (couple_id, created_at desc);
create unique index call_proposals_one_pending_per_proposer on public.call_proposals (proposer_id)
  where status = 'pending';

-- ================================================================ 3. WATCH TOGETHER
create table public.watch_items (
  id         uuid primary key,                    -- client-generated
  couple_id  uuid not null references public.couples (id) on delete cascade,
  added_by   uuid not null references auth.users (id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 80),
  note       text check (note is null or char_length(note) <= 80),
  status     text not null default 'queued' check (status in ('queued','watching','watched')),
  "position" int  not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index watch_items_couple_idx on public.watch_items (couple_id, "position", created_at);
create trigger watch_items_touch before update on public.watch_items
  for each row execute function private.touch_updated_at();

-- rate-limit log (add / start) that survives deletes of items
create table private.watch_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  action     text not null check (action in ('add','start')),
  created_at timestamptz not null default now()
);
create index watch_log_user_idx on private.watch_log (user_id, action, created_at desc);

-- ================================================================ 4. RITUALS
create table public.ritual_sessions (
  id         uuid primary key,                    -- client-generated
  couple_id  uuid not null references public.couples (id) on delete cascade,
  kind       text not null check (kind in ('tea','cook','song','moon')),
  started_by uuid not null references auth.users (id) on delete cascade,
  started_at timestamptz not null default now(),
  joined_by  uuid references auth.users (id) on delete cascade,
  joined_at  timestamptz,
  ended_at   timestamptz,
  check (joined_by is null or joined_by <> started_by)
);
create index ritual_sessions_couple_idx on public.ritual_sessions (couple_id, started_at desc);
create unique index ritual_sessions_one_open_per_couple on public.ritual_sessions (couple_id)
  where ended_at is null;

-- ================================================================ 5. SECRET MISSIONS
create table public.mission_catalog (
  id         uuid primary key default gen_random_uuid(),
  body       text not null unique check (char_length(body) between 1 and 140),
  created_at timestamptz not null default now()
);

create table public.user_missions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  couple_id  uuid not null references public.couples (id) on delete cascade,
  week_start date not null,                       -- ISO Monday in the user's timezone
  mission_id uuid not null references public.mission_catalog (id),
  swaps      int  not null default 0 check (swaps between 0 and 2),
  done_at    timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, week_start)
);
create index user_missions_couple_idx on public.user_missions (couple_id);

-- ================================================================ 6. WISHLIST
-- vault_items.gift_idea is a partner-authored secret for the OTHER person; it does not model an
-- owner-written list that the partner claims, so these are new tables.
create or replace function private.valid_sizes(p jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'object' then false
    when (select count(*) from jsonb_object_keys(p)) > 12 then false
    else not exists (
      select 1 from jsonb_each(p) e
      where char_length(e.key) not between 1 and 20
         or jsonb_typeof(e.value) <> 'string'
         or char_length(e.value #>> '{}') > 20)
  end
$$;

create table public.likes_profile (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  couple_id   uuid references public.couples (id) on delete set null,
  sizes       jsonb not null default '{}'::jsonb check (private.valid_sizes(sizes)),
  always_yes  text check (always_yes is null or char_length(always_yes) <= 200),
  ideal_date  text check (ideal_date is null or char_length(ideal_date) <= 200),
  updated_at  timestamptz not null default now()
);
create trigger likes_profile_touch before update on public.likes_profile
  for each row execute function private.touch_updated_at();

create table public.wish_items (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users (id) on delete cascade,
  couple_id  uuid not null references public.couples (id) on delete cascade,
  "text"     text not null check (char_length("text") between 1 and 120),
  created_at timestamptz not null default now()
);
create index wish_items_owner_idx on public.wish_items (owner_id, created_at);
create index wish_items_couple_idx on public.wish_items (couple_id);

-- claims live in a private table: NOT client-readable, so the owner can never see them
create table private.wish_claims (
  wish_id    uuid primary key references public.wish_items (id) on delete cascade,
  claimed_by uuid not null references auth.users (id) on delete cascade,
  claimed_at timestamptz not null default now()
);

create or replace function private.trg_wish_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.wish_items where owner_id = new.owner_id) >= 100 then
    raise exception using errcode = 'P0001', message = 'WISH_LIMIT';
  end if;
  return new;
end $$;
create trigger wish_items_limit before insert on public.wish_items
  for each row execute function private.trg_wish_limit();

-- ================================================================ 7. FALL ASLEEP TOGETHER (log only)
create table public.sleep_sessions (
  id           uuid primary key,                  -- client-generated
  couple_id    uuid not null references public.couples (id) on delete cascade,
  started_by   uuid not null references auth.users (id) on delete cascade,
  started_at   timestamptz not null,
  ended_at     timestamptz not null,
  both_present boolean not null default false,
  created_at   timestamptz not null default now(),
  check (ended_at > started_at)
);
create index sleep_sessions_couple_idx on public.sleep_sessions (couple_id, created_at desc);

-- ================================================================ 8. DOODLES
create or replace function private.valid_doodle_svg(p jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  palette constant text[] := array['blush','butter','lavender','sky','mint','rose'];
  s jsonb; pt jsonb; f jsonb; k text; v_has_fills boolean := false; v_n int;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return false; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('strokes', 'fills') then return false; end if;
  end loop;
  if jsonb_typeof(p -> 'strokes') is distinct from 'array' then return false; end if;
  if jsonb_array_length(p -> 'strokes') > 200 then return false; end if;
  if p ? 'fills' then
    if jsonb_typeof(p -> 'fills') is distinct from 'array' then return false; end if;
    if jsonb_array_length(p -> 'fills') > 20 then return false; end if;
    v_has_fills := jsonb_array_length(p -> 'fills') > 0;
  end if;
  if jsonb_array_length(p -> 'strokes') = 0 and not v_has_fills then return false; end if;
  if octet_length(p::text) > 600000 then return false; end if;
  for s in select * from jsonb_array_elements(p -> 'strokes') loop
    if jsonb_typeof(s) <> 'object' then return false; end if;
    if jsonb_typeof(s -> 'color') is distinct from 'string' then return false; end if;
    if not ((s ->> 'color') = any (palette)) then return false; end if;
    if jsonb_typeof(s -> 'width') is distinct from 'number' then return false; end if;
    if (s ->> 'width')::numeric not between 2 and 24 then return false; end if;
    if jsonb_typeof(s -> 'points') is distinct from 'array' then return false; end if;
    v_n := jsonb_array_length(s -> 'points');
    if v_n not between 1 and 500 then return false; end if;
    for pt in select * from jsonb_array_elements(s -> 'points') loop
      if jsonb_typeof(pt) <> 'array' then return false; end if;
      if jsonb_array_length(pt) <> 2 then return false; end if;
      if jsonb_typeof(pt -> 0) is distinct from 'number' or jsonb_typeof(pt -> 1) is distinct from 'number' then
        return false;
      end if;
      if (pt ->> 0)::numeric not between 0 and 1 then return false; end if;
      if (pt ->> 1)::numeric not between 0 and 1 then return false; end if;
    end loop;
  end loop;
  if v_has_fills then
    for f in select * from jsonb_array_elements(p -> 'fills') loop
      if jsonb_typeof(f) <> 'object' then return false; end if;
      if jsonb_typeof(f -> 'x') is distinct from 'number' or jsonb_typeof(f -> 'y') is distinct from 'number' then
        return false;
      end if;
      if (f ->> 'x')::numeric not between 0 and 1 then return false; end if;
      if (f ->> 'y')::numeric not between 0 and 1 then return false; end if;
      if jsonb_typeof(f -> 'color') is distinct from 'string' then return false; end if;
      if not ((f ->> 'color') = any (palette)) then return false; end if;
    end loop;
  end if;
  return true;
end $$;

create table public.doodles (
  id           uuid primary key,                  -- client-generated
  couple_id    uuid not null references public.couples (id) on delete cascade,
  sender_id    uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  kind         text not null check (kind in ('svg','photo')),
  svg          jsonb,
  photo_path   text check (photo_path is null or char_length(photo_path) <= 300),
  caption      text check (caption is null or char_length(caption) <= 80),
  created_at   timestamptz not null default now(),
  check (sender_id <> recipient_id),
  check ((kind = 'svg' and svg is not null and photo_path is null and private.valid_doodle_svg(svg))
      or (kind = 'photo' and photo_path is not null and svg is null))
);
create index doodles_recipient_idx on public.doodles (recipient_id, created_at desc);
create index doodles_couple_idx on public.doodles (couple_id, created_at desc);

-- ---------------------------------------------------------------- grants + RLS
revoke all on public.morning_voices, public.call_proposals, public.watch_items, public.ritual_sessions,
  public.mission_catalog, public.user_missions, public.likes_profile, public.wish_items,
  public.sleep_sessions, public.doodles from anon, authenticated;
revoke all on private.watch_log, private.wish_claims from anon, authenticated;

grant select on public.morning_voices, public.call_proposals, public.watch_items, public.ritual_sessions,
  public.user_missions, public.likes_profile, public.sleep_sessions, public.doodles to authenticated;
grant select on public.wish_items to authenticated;
grant insert (id, owner_id, couple_id, "text") on public.wish_items to authenticated;
grant update ("text") on public.wish_items to authenticated;
grant delete on public.wish_items to authenticated;
-- mission_catalog: no client access at all (RPC returns only the caller's own mission text)
grant all on public.morning_voices, public.call_proposals, public.watch_items, public.ritual_sessions,
  public.mission_catalog, public.user_missions, public.likes_profile, public.wish_items,
  public.sleep_sessions, public.doodles to service_role;

alter table public.morning_voices  enable row level security;
alter table public.call_proposals  enable row level security;
alter table public.watch_items     enable row level security;
alter table public.ritual_sessions enable row level security;
alter table public.mission_catalog enable row level security;
alter table public.user_missions   enable row level security;
alter table public.likes_profile   enable row level security;
alter table public.wish_items      enable row level security;
alter table public.sleep_sessions  enable row level security;
alter table public.doodles         enable row level security;
alter table private.watch_log      enable row level security;
alter table private.wish_claims    enable row level security;

-- voices: sender always; recipient only once deliver_after has passed and not superseded
create policy morning_voices_select on public.morning_voices for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids())
         and (sender_id = (select auth.uid())
              or (recipient_id = (select auth.uid()) and deliver_after <= now() and superseded_at is null)));
create policy call_proposals_select on public.call_proposals for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy watch_items_select on public.watch_items for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy ritual_sessions_select on public.ritual_sessions for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
-- missions: ONLY the owner; the partner sees completion through get_partner_mission_status()
create policy user_missions_select on public.user_missions for select to authenticated
  using (user_id = (select auth.uid()));
-- likes: owner + partner (active couple)
create policy likes_profile_select on public.likes_profile for select to authenticated
  using (user_id = (select auth.uid()) or user_id = (select private.partner_id()));
create policy wish_items_select on public.wish_items for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy wish_items_insert on public.wish_items for insert to authenticated
  with check (owner_id = (select auth.uid()) and couple_id = (select private.get_my_couple_id()));
create policy wish_items_update on public.wish_items for update to authenticated
  using (owner_id = (select auth.uid()) and couple_id = (select private.get_my_couple_id()))
  with check (owner_id = (select auth.uid()) and couple_id = (select private.get_my_couple_id()));
create policy wish_items_delete on public.wish_items for delete to authenticated
  using (owner_id = (select auth.uid()));
create policy sleep_sessions_select on public.sleep_sessions for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy doodles_select on public.doodles for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));

-- ---------------------------------------------------------------- storage: voices + doodles
insert into storage.buckets (id, name, public, file_size_limit) values ('voices', 'voices', false, 3145728)
  on conflict (id) do update set public = false, file_size_limit = 3145728;
insert into storage.buckets (id, name, public, file_size_limit) values ('doodles', 'doodles', false, 5242880)
  on conflict (id) do update set public = false, file_size_limit = 5242880;

-- voices: {couple_id}/{sender_id}/{uuid}.m4a. Sender reads own; recipient reads once delivered.
create or replace function private.voice_readable(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (storage.foldername(p_name))[2] = (select auth.uid())::text
      or exists (select 1 from public.morning_voices v
                 where v.storage_path = p_name and v.recipient_id = (select auth.uid())
                   and v.deliver_after <= now() and v.superseded_at is null)
$$;

create policy voices_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'voices' and (select private.voice_readable(name)));
create policy voices_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'voices'
         and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
         and (storage.foldername(name))[2] = (select auth.uid())::text);
create policy voices_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'voices' and (storage.foldername(name))[2] = (select auth.uid())::text);

-- doodles: {couple_id}/{sender_id}/{uuid}.{ext}. Both partners read (couple readable window).
create policy doodles_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'doodles'
         and (storage.foldername(name))[1] in (select c::text from private.get_my_readable_couple_ids() c));
create policy doodles_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'doodles'
         and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
         and (storage.foldername(name))[2] = (select auth.uid())::text);
create policy doodles_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'doodles' and (storage.foldername(name))[2] = (select auth.uid())::text);

-- ---------------------------------------------------------------- interaction_days feed (insert-only tables)
create trigger morning_voices_touch_day after insert on public.morning_voices for each row execute function private.trg_touch_day();
create trigger call_proposals_touch_day after insert on public.call_proposals for each row execute function private.trg_touch_day();
create trigger watch_items_touch_day    after insert on public.watch_items    for each row execute function private.trg_touch_day();
create trigger sleep_sessions_touch_day after insert on public.sleep_sessions for each row execute function private.trg_touch_day();
create trigger doodles_touch_day        after insert on public.doodles        for each row execute function private.trg_touch_day();
create trigger wish_items_touch_day     after insert on public.wish_items     for each row execute function private.trg_touch_day();
-- rituals, missions, likes_profile and watch countdowns mark the day from their RPCs (private.mark_day)

-- ================================================================ RPCs: 1. MORNING VOICE
-- release voices whose deliver_after has passed (broadcast 'voice_ready' state 'ready'). Cron + queue RPC.
create or replace function private.release_due_voices(p_sender uuid default null)
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select v.id, v.couple_id, v.sender_id, v.recipient_id, v.deliver_after
           from public.morning_voices v
           where v.released_at is null and v.superseded_at is null and v.deliver_after <= now()
             and (p_sender is null or v.sender_id = p_sender)
           for update skip locked loop
    update public.morning_voices set released_at = now() where id = r.id;
    perform private.broadcast(r.couple_id, 'voice_ready', jsonb_build_object(
      'id', r.id, 'sender_id', r.sender_id, 'recipient_id', r.recipient_id,
      'deliver_after', r.deliver_after, 'state', 'ready'));
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.queue_morning_voice(p_client_id uuid, p_path text, p_duration_ms int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_deliver timestamptz; v_name text; p public.profiles;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('voice:' || uid::text, 0));
  if exists (select 1 from public.morning_voices where id = p_client_id) then return p_client_id; end if; -- replay
  if p_duration_ms is null or p_duration_ms not between 500 and 30000 then perform private.err('INVALID_DURATION'); end if;
  if p_path is null or char_length(p_path) > 300
     or p_path not like v_couple::text || '/' || uid::text || '/%'
     or p_path not like '%.m4a' or position('..' in p_path) > 0 then
    perform private.err('INVALID_PATH');
  end if;
  select * into p from public.profiles where id = v_to;
  if not found or p.sleep_start = p.sleep_end then
    v_deliver := now();                          -- no sleep window: deliver right away
  else
    v_deliver := coalesce(private.next_sleep_end(v_to), now());
  end if;
  -- at most one undelivered voice per sender: replace the queued one
  perform private.release_due_voices(uid);
  with s as (
    update public.morning_voices set superseded_at = now()
     where sender_id = uid and released_at is null and superseded_at is null
    returning id)
  update public.notification_outbox o set sent_at = now()
    from s where o.kind = 'voice' and o.sent_at is null and o.payload ->> 'voice_id' = s.id::text;
  insert into public.morning_voices (id, couple_id, sender_id, recipient_id, storage_path, duration_ms, deliver_after)
  values (p_client_id, v_couple, uid, v_to, p_path, p_duration_ms, v_deliver);
  v_name := private.display_name_of(uid);
  insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key, deliver_after)
  values (v_to, 'voice', v_name, v_name || ' left you a good-morning voice note',
          jsonb_build_object('couple_id', v_couple, 'sender_id', uid, 'voice_id', p_client_id),
          false, 'voice', v_deliver);
  if v_deliver > now() then
    perform private.broadcast(v_couple, 'voice_ready', jsonb_build_object(
      'id', p_client_id, 'sender_id', uid, 'recipient_id', v_to, 'deliver_after', v_deliver, 'state', 'queued'));
  else
    perform private.release_due_voices(uid);
  end if;
  return p_client_id;
end $$;

create or replace function public.mark_voice_played(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v public.morning_voices; v_couple uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  select * into v from public.morning_voices
   where id = p_id and recipient_id = uid and couple_id = v_couple
     and deliver_after <= now() and superseded_at is null
   for update;
  if not found then perform private.err('VOICE_NOT_FOUND'); end if;
  if v.played_at is not null then return; end if;
  update public.morning_voices set played_at = now() where id = p_id;
  perform private.broadcast(v_couple, 'voice_played', jsonb_build_object(
    'id', p_id, 'recipient_id', uid, 'played_at', now()));
end $$;

-- ================================================================ RPCs: 2. CALLS
create or replace function public.propose_call(p_client_id uuid, p_at timestamptz, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_note text := nullif(btrim(p_note), ''); v_old uuid; v_name text;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if exists (select 1 from public.call_proposals where id = p_client_id) then return p_client_id; end if;
  if p_at is null or p_at <= now() or p_at > now() + interval '14 days' then perform private.err('INVALID_TIME'); end if;
  if v_note is not null and char_length(v_note) > 80 then perform private.err('INVALID_NOTE'); end if;
  perform pg_advisory_xact_lock(hashtextextended('call:' || uid::text, 0));
  with s as (
    update public.call_proposals set status = 'cancelled', responded_at = now()
     where proposer_id = uid and status = 'pending' returning id)
  select id into v_old from s limit 1;
  insert into public.call_proposals (id, couple_id, proposer_id, recipient_id, "at", note)
  values (p_client_id, v_couple, uid, v_to, p_at, v_note);
  perform private.broadcast(v_couple, 'call_proposal', jsonb_build_object(
    'id', p_client_id, 'proposer_id', uid, 'at', p_at, 'note', v_note, 'status', 'pending', 'replaces', v_old));
  v_name := private.display_name_of(uid);
  perform private.notify_user(v_to, 'call_proposal', v_name, v_name || ' suggested a time to call',
    jsonb_build_object('couple_id', v_couple, 'proposer_id', uid, 'call_id', p_client_id, 'status', 'pending'),
    'call_proposal');
  return p_client_id;
end $$;

create or replace function public.respond_call(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; c public.call_proposals; v_name text;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_status is null or p_status not in ('accepted','declined') then perform private.err('INVALID_STATUS'); end if;
  select * into c from public.call_proposals where id = p_id and couple_id = v_couple for update;
  if not found then perform private.err('CALL_NOT_FOUND'); end if;
  if c.recipient_id <> uid then perform private.err('NOT_RECIPIENT'); end if;
  if c.status = p_status then return; end if;   -- idempotent replay
  if c.status <> 'pending' then perform private.err('NOT_PENDING'); end if;
  if p_status = 'accepted' and c."at" <= now() then perform private.err('CALL_EXPIRED'); end if;
  update public.call_proposals set status = p_status, responded_at = now() where id = p_id;
  perform private.broadcast(v_couple, 'call_proposal', jsonb_build_object(
    'id', p_id, 'proposer_id', c.proposer_id, 'at', c."at", 'note', c.note, 'status', p_status));
  v_name := private.display_name_of(uid);
  perform private.notify_user(c.proposer_id, 'call_proposal', v_name,
    v_name || case when p_status = 'accepted' then ' said yes to your call time' else ' cannot make that call time' end,
    jsonb_build_object('couple_id', v_couple, 'proposer_id', c.proposer_id, 'call_id', p_id, 'status', p_status),
    'call_proposal');
end $$;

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
    perform private.notify_user(v_to, 'call_proposal', v_name, v_name || ' cancelled the call',
      jsonb_build_object('couple_id', v_couple, 'proposer_id', uid, 'call_id', p_id, 'status', 'cancelled'),
      'call_proposal');
  end if;
end $$;

-- ================================================================ RPCs: 3. WATCH TOGETHER
create or replace function public.add_watch_item(p_client_id uuid, p_title text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_tz text; v_count int;
  v_title text := btrim(p_title); v_note text := nullif(btrim(p_note), ''); v_pos int;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if exists (select 1 from public.watch_items where id = p_client_id) then return p_client_id; end if;
  if v_title is null or char_length(v_title) not between 1 and 80 then perform private.err('INVALID_TITLE'); end if;
  if v_note is not null and char_length(v_note) > 80 then perform private.err('INVALID_NOTE'); end if;
  perform pg_advisory_xact_lock(hashtextextended('watch:' || uid::text, 0));
  select timezone into v_tz from public.profiles where id = uid;
  select count(*) into v_count from private.watch_log
   where user_id = uid and action = 'add'
     and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if v_count >= 30 then perform private.err('RATE_LIMITED'); end if;
  select coalesce(max(w."position"), 0) + 1 into v_pos from public.watch_items w where w.couple_id = v_couple;
  insert into public.watch_items (id, couple_id, added_by, title, note, "position")
  values (p_client_id, v_couple, uid, v_title, v_note, v_pos);
  insert into private.watch_log (user_id, action) values (uid, 'add');
  perform private.broadcast(v_couple, 'watch_item', jsonb_build_object('id', p_client_id, 'change', 'added'));
  return p_client_id;
end $$;

-- null argument = leave unchanged; p_note = '' clears the note
create or replace function public.update_watch_item(
  p_id uuid, p_status text default null, p_note text default null, p_position int default null)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; w public.watch_items; v_note text;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_status is not null and p_status not in ('queued','watching','watched') then perform private.err('INVALID_STATUS'); end if;
  if p_note is not null and char_length(btrim(p_note)) > 80 then perform private.err('INVALID_NOTE'); end if;
  if p_position is not null and p_position not between 0 and 100000 then perform private.err('INVALID_POSITION'); end if;
  select * into w from public.watch_items where id = p_id and couple_id = v_couple for update;
  if not found then perform private.err('WATCH_NOT_FOUND'); end if;
  v_note := case when p_note is null then w.note else nullif(btrim(p_note), '') end;
  update public.watch_items
     set status = coalesce(p_status, status), note = v_note, "position" = coalesce(p_position, "position")
   where id = p_id;
  perform private.broadcast(v_couple, 'watch_item', jsonb_build_object('id', p_id, 'change', 'updated'));
end $$;

create or replace function public.remove_watch_item(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  delete from public.watch_items where id = p_id and couple_id = v_couple;
  if not found then perform private.err('WATCH_NOT_FOUND'); end if;
  perform private.broadcast(v_couple, 'watch_item', jsonb_build_object('id', p_id, 'change', 'removed'));
end $$;

-- returns the server time both clients count down to (now + 5 s)
create or replace function public.start_watch_countdown(p_item_id uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_tz text; v_count int; v_starts timestamptz := now() + interval '5 seconds';
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('watch:' || uid::text, 0));
  if not exists (select 1 from public.watch_items where id = p_item_id and couple_id = v_couple) then
    perform private.err('WATCH_NOT_FOUND');
  end if;
  select timezone into v_tz from public.profiles where id = uid;
  select count(*) into v_count from private.watch_log
   where user_id = uid and action = 'start'
     and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if v_count >= 30 then perform private.err('RATE_LIMITED'); end if;
  insert into private.watch_log (user_id, action) values (uid, 'start');
  update public.watch_items set status = 'watching' where id = p_item_id;
  perform private.mark_day(v_couple);
  perform private.broadcast(v_couple, 'watch_countdown', jsonb_build_object(
    'item_id', p_item_id, 'starts_at', v_starts, 'started_by', uid));
  return v_starts;
end $$;

-- ================================================================ RPCs: 4. RITUALS
create or replace function public.start_ritual(p_client_id uuid, p_kind text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; s public.ritual_sessions; v_name text; v_label text;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_kind is null or p_kind not in ('tea','cook','song','moon') then perform private.err('INVALID_KIND'); end if;
  perform pg_advisory_xact_lock(hashtextextended('ritual:' || v_couple::text, 0));
  if exists (select 1 from public.ritual_sessions where id = p_client_id) then return p_client_id; end if; -- replay
  -- sessions forgotten open for 6 h are closed (no cargo)
  update public.ritual_sessions set ended_at = now()
   where couple_id = v_couple and ended_at is null and started_at < now() - interval '6 hours';
  select * into s from public.ritual_sessions where couple_id = v_couple and ended_at is null;
  if found then
    if s.kind = p_kind then return s.id; end if;
    perform private.err('RITUAL_OPEN');
  end if;
  insert into public.ritual_sessions (id, couple_id, kind, started_by) values (p_client_id, v_couple, p_kind, uid);
  perform private.mark_day(v_couple);
  perform private.broadcast(v_couple, 'ritual', jsonb_build_object(
    'id', p_client_id, 'kind', p_kind, 'state', 'started', 'started_by', uid));
  v_name := private.display_name_of(uid);
  v_label := case p_kind when 'tea' then 'tea time' when 'cook' then 'a cook-along'
                         when 'song' then 'a listen-along' else 'a moon watch' end;
  perform private.notify_user(v_to, 'ritual', v_name, v_name || ' started ' || v_label || '. Join in?',
    jsonb_build_object('couple_id', v_couple, 'ritual_id', p_client_id, 'kind', p_kind, 'started_by', uid),
    'ritual');
  return p_client_id;
end $$;

create or replace function public.join_ritual(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; s public.ritual_sessions;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  select * into s from public.ritual_sessions where id = p_id and couple_id = v_couple for update;
  if not found then perform private.err('RITUAL_NOT_FOUND'); end if;
  if s.started_by = uid then perform private.err('NOT_PARTNER'); end if;
  if s.ended_at is not null then perform private.err('RITUAL_ENDED'); end if;
  if s.joined_at is not null then return; end if;
  update public.ritual_sessions set joined_by = uid, joined_at = now() where id = p_id;
  perform private.mark_day(v_couple);
  perform private.broadcast(v_couple, 'ritual', jsonb_build_object(
    'id', p_id, 'kind', s.kind, 'state', 'joined', 'started_by', s.started_by, 'joined_by', uid));
end $$;

create or replace function public.end_ritual(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; s public.ritual_sessions; v_cargo boolean := false;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  select * into s from public.ritual_sessions where id = p_id and couple_id = v_couple for update;
  if not found then perform private.err('RITUAL_NOT_FOUND'); end if;
  if s.ended_at is not null then return; end if;   -- idempotent
  update public.ritual_sessions set ended_at = now() where id = p_id;
  if s.joined_at is not null and now() - s.joined_at >= interval '60 seconds' then
    perform private.award_cargo(v_couple,
      case s.kind when 'tea' then 'tea_bag' when 'cook' then 'sticker_heart'
                  when 'song' then 'ribbon' else 'moon_charm' end,
      s.started_by, 'ritual', 'ritual:' || p_id::text);
    v_cargo := true;
  end if;
  perform private.mark_day(v_couple);
  perform private.broadcast(v_couple, 'ritual', jsonb_build_object(
    'id', p_id, 'kind', s.kind, 'state', 'ended', 'cargo', v_cargo));
end $$;

-- ================================================================ RPCs: 5. SECRET MISSIONS
create or replace function private.pick_mission(p_user uuid, p_exclude uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select m.id into v from public.mission_catalog m
   where m.id is distinct from p_exclude
     and not exists (select 1 from public.user_missions u
                      where u.user_id = p_user and u.mission_id = m.id and u.week_start > current_date - 140)
   order by random() limit 1;
  if v is null then
    select m.id into v from public.mission_catalog m
     where m.id is distinct from p_exclude order by random() limit 1;
  end if;
  if v is null then perform private.err('NO_MISSIONS'); end if;
  return v;
end $$;

create or replace function private.week_start_of(p_user uuid)
returns date language sql stable security definer set search_path = '' as $$
  select date_trunc('week', now() at time zone coalesce((select timezone from public.profiles where id = p_user), 'UTC'))::date
$$;

create or replace function private.ensure_mission(p_user uuid, p_couple uuid)
returns public.user_missions language plpgsql security definer set search_path = '' as $$
declare um public.user_missions; v_week date := private.week_start_of(p_user);
begin
  perform pg_advisory_xact_lock(hashtextextended('mission:' || p_user::text, 0));
  select * into um from public.user_missions u where u.user_id = p_user and u.week_start = v_week;
  if found then return um; end if;
  insert into public.user_missions (user_id, couple_id, week_start, mission_id)
  values (p_user, p_couple, v_week, private.pick_mission(p_user, null))
  on conflict do nothing;
  select * into um from public.user_missions u where u.user_id = p_user and u.week_start = v_week;
  return um;
end $$;

create or replace function public.get_my_mission()
returns table (mission_id uuid, body text, week_start date, swaps int, done_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; um public.user_missions;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  um := private.ensure_mission(uid, v_couple);
  return query select um.mission_id, c.body, um.week_start, um.swaps, um.done_at
                 from public.mission_catalog c where c.id = um.mission_id;
end $$;

create or replace function public.swap_mission()
returns table (mission_id uuid, body text, week_start date, swaps int, done_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; um public.user_missions; v_new uuid;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  um := private.ensure_mission(uid, v_couple);
  if um.done_at is not null then perform private.err('MISSION_DONE'); end if;
  if um.swaps >= 2 then perform private.err('SWAP_LIMIT'); end if;
  v_new := private.pick_mission(uid, um.mission_id);
  update public.user_missions u set mission_id = v_new, swaps = u.swaps + 1
   where u.id = um.id returning * into um;
  return query select um.mission_id, c.body, um.week_start, um.swaps, um.done_at
                 from public.mission_catalog c where c.id = um.mission_id;
end $$;

create or replace function public.complete_mission()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; um public.user_missions;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  select * into um from public.user_missions u
   where u.user_id = uid and u.week_start = private.week_start_of(uid) for update;
  if not found then perform private.err('NO_MISSION'); end if;
  if um.done_at is not null then return; end if;
  update public.user_missions set done_at = now() where id = um.id;
  perform private.mark_day(v_couple);
  perform private.broadcast(v_couple, 'mission_done', jsonb_build_object(
    'user_id', uid, 'week_start', um.week_start));
end $$;

-- the partner sees ONLY week + whether it is done (never the mission id or text)
create or replace function public.get_partner_mission_status()
returns table (week_start date, assigned boolean, done_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_week date;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  v_week := private.week_start_of(v_to);
  return query select v_week,
    exists (select 1 from public.user_missions u where u.user_id = v_to and u.week_start = v_week),
    (select u.done_at from public.user_missions u where u.user_id = v_to and u.week_start = v_week);
end $$;

-- ================================================================ RPCs: 6. WISHLIST
create or replace function public.set_likes_profile(p_sizes jsonb, p_always_yes text, p_ideal_date text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_always text := nullif(btrim(p_always_yes), ''); v_ideal text := nullif(btrim(p_ideal_date), '');
  v_couple uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if not private.valid_sizes(coalesce(p_sizes, '{}'::jsonb)) then perform private.err('INVALID_SIZES'); end if;
  if char_length(coalesce(v_always, '')) > 200 or char_length(coalesce(v_ideal, '')) > 200 then
    perform private.err('INVALID_TEXT');
  end if;
  v_couple := private.get_my_couple_id();
  insert into public.likes_profile (user_id, couple_id, sizes, always_yes, ideal_date)
  values (uid, v_couple, coalesce(p_sizes, '{}'::jsonb), v_always, v_ideal)
  on conflict (user_id) do update
    set couple_id = excluded.couple_id, sizes = excluded.sizes,
        always_yes = excluded.always_yes, ideal_date = excluded.ideal_date;
  if private.active_couple_of(uid) is not null then perform private.mark_day(private.active_couple_of(uid)); end if;
end $$;

-- claimed_by_me is true only for a caller who is NOT the owner and holds the claim; the owner never learns of claims
create or replace function public.get_wish_items(p_owner uuid)
returns table (id uuid, owner_id uuid, "text" text, created_at timestamptz, claimed_by_me boolean)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_owner is null or p_owner not in (uid, v_to) then perform private.err('NOT_PARTNER'); end if;
  return query
    select w.id, w.owner_id, w."text", w.created_at,
           (p_owner <> uid and exists (select 1 from private.wish_claims k
                                        where k.wish_id = w.id and k.claimed_by = uid))
      from public.wish_items w
     where w.owner_id = p_owner and w.couple_id = v_couple
     order by w.created_at, w.id;
end $$;

create or replace function public.claim_wish(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; w public.wish_items;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  select * into w from public.wish_items where id = p_id and couple_id = v_couple;
  if not found then perform private.err('WISH_NOT_FOUND'); end if;
  if w.owner_id = uid then perform private.err('CANNOT_CLAIM_OWN'); end if;
  insert into private.wish_claims (wish_id, claimed_by) values (p_id, uid) on conflict do nothing;
  -- deliberately no broadcast and no notification: the owner must never learn of a claim
end $$;

create or replace function public.unclaim_wish(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; w public.wish_items;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  select * into w from public.wish_items where id = p_id and couple_id = v_couple;
  if not found then perform private.err('WISH_NOT_FOUND'); end if;
  if w.owner_id = uid then perform private.err('CANNOT_CLAIM_OWN'); end if;
  delete from private.wish_claims where wish_id = p_id and claimed_by = uid;
end $$;

-- ================================================================ RPCs: 7. SLEEP SESSIONS
create or replace function public.log_sleep_session(
  p_client_id uuid, p_started_at timestamptz, p_ended_at timestamptz, p_both boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_tz text; v_count int;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if exists (select 1 from public.sleep_sessions where id = p_client_id) then return p_client_id; end if;
  if p_started_at is null or p_ended_at is null or p_ended_at <= p_started_at
     or p_ended_at - p_started_at > interval '16 hours'
     or p_ended_at > now() + interval '5 minutes'
     or p_started_at < now() - interval '48 hours' then
    perform private.err('INVALID_SESSION');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sleepsess:' || uid::text, 0));
  select timezone into v_tz from public.profiles where id = uid;
  select count(*) into v_count from public.sleep_sessions
   where started_by = uid and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if v_count >= 10 then perform private.err('RATE_LIMITED'); end if;
  insert into public.sleep_sessions (id, couple_id, started_by, started_at, ended_at, both_present)
  values (p_client_id, v_couple, uid, p_started_at, p_ended_at, coalesce(p_both, false))
  on conflict do nothing;
  return p_client_id;
end $$;

-- ================================================================ RPCs: 8. DOODLES
create or replace function public.send_doodle(
  p_client_id uuid, p_kind text, p_svg jsonb, p_path text, p_caption text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_tz text; v_count int; v_rows int;
  v_caption text := nullif(btrim(p_caption), '');
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('doodle:' || uid::text, 0));
  if exists (select 1 from public.doodles where id = p_client_id) then return p_client_id; end if; -- replay
  if p_kind is null or p_kind not in ('svg','photo') then perform private.err('INVALID_KIND'); end if;
  if v_caption is not null and char_length(v_caption) > 80 then perform private.err('INVALID_CAPTION'); end if;
  if p_kind = 'svg' then
    if not private.valid_doodle_svg(p_svg) then perform private.err('INVALID_SVG'); end if;
  else
    if p_path is null or char_length(p_path) > 300
       or p_path not like v_couple::text || '/' || uid::text || '/%'
       or position('..' in p_path) > 0 then
      perform private.err('INVALID_PATH');
    end if;
  end if;
  select timezone into v_tz from public.profiles where id = uid;
  select count(*) into v_count from public.doodles
   where sender_id = uid and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if v_count >= 50 then perform private.err('RATE_LIMITED'); end if;
  insert into public.doodles (id, couple_id, sender_id, recipient_id, kind, svg, photo_path, caption)
  values (p_client_id, v_couple, uid, v_to, p_kind,
          case when p_kind = 'svg' then p_svg end, case when p_kind = 'photo' then p_path end, v_caption)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return p_client_id; end if;
  perform private.broadcast(v_couple, 'doodle', jsonb_build_object(
    'id', p_client_id, 'sender_id', uid, 'kind', p_kind, 'caption', v_caption));
  -- SILENT data-only push so the widget reloads (no alert, never a sleep-window digest)
  insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
  values (v_to, 'doodle', jsonb_build_object('couple_id', v_couple, 'sender_id', uid, 'doodle_id', p_client_id),
          true, 'doodle');
  return p_client_id;
end $$;

create or replace function public.latest_doodle_for_me()
returns table (id uuid, sender_id uuid, kind text, svg jsonb, photo_path text, caption text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  return query
    select d.id, d.sender_id, d.kind, d.svg, d.photo_path, d.caption, d.created_at
      from public.doodles d
     where d.recipient_id = uid and d.couple_id = v_couple
     order by d.created_at desc, d.id desc
     limit 1;
end $$;

-- ================================================================ delete-account / purge integration
-- svc_delete_user_content now also returns the user's voices/ and doodles/ storage paths
-- and deletes the rows they authored (other rows cascade when the auth user is deleted).
create or replace function public.svc_delete_user_content(p_user_id uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare v_paths text[];
begin
  select coalesce(array_agg(distinct p), '{}') into v_paths from (
    select 'memories/' || m.storage_path as p from public.memories m
      where m.user_id = p_user_id and m.storage_path is not null
    union all
    select pr.bucket || '/' || pr.name from (
      select o.bucket_id as bucket, o.name from storage.objects o
      where (o.bucket_id = 'memories' and (storage.foldername(o.name))[2] = p_user_id::text)
         or (o.bucket_id in ('voices', 'doodles') and (storage.foldername(o.name))[2] = p_user_id::text)
         or (o.bucket_id = 'avatars' and (storage.foldername(o.name))[1] = p_user_id::text)) pr
    union all
    select 'avatars/' || pf.avatar_path from public.profiles pf
      where pf.id = p_user_id and pf.avatar_path is not null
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
  delete from public.push_tokens      where user_id = p_user_id;
  update public.profiles set avatar_path = null where id = p_user_id;
  return v_paths;
end $$;

-- ================================================================ cron: release due voices every minute
do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping release-voices';
    return;
  end if;
  perform cron.schedule('release-voices', '* * * * *', $c$select private.release_due_voices()$c$);
exception when others then
  raise notice 'cron scheduling skipped: %', sqlerrm;
end $$;

-- ================================================================ mission catalog (idempotent seed)
insert into public.mission_catalog (body) values
  ('Send a photo of the view from the window you look out of most, with the time you took it.'),
  ('Write down three small things you noticed about them this week and tell them one tonight.'),
  ('Mail them a postcard or a folded handwritten note. Stamps only, nothing fancy.'),
  ('Cook something they love and send a photo of how it actually turned out.'),
  ('Record 20 seconds of the sound outside your door right now and send it.'),
  ('Pick a song that reminds you of them and tell them which line, and why.'),
  ('Find an old photo of the two of you and send it with the date and what you remember about that day.'),
  ('Draw them something badly on purpose and send a photo of it.'),
  ('Wear something they gave you today and tell them at the end of the day.'),
  ('Learn one phrase in a language they speak or like and slip it into a message.'),
  ('Take a ten-minute walk and send a photo of the first thing that makes you think of them.'),
  ('Make a playlist of five songs for their commute or bedtime and put them in an order that means something.'),
  ('Ask about a childhood memory you have not heard yet, then ask two follow-up questions.'),
  ('Plan a meal you would cook together in the same kitchen and write out the shopping list.'),
  ('Send the name of a book, show, or podcast episode you want to share, plus one reason.'),
  ('Write a note and tuck it in your bag for your next visit. Tell them it exists, not what it says.'),
  ('Eat dinner at the same time tonight and describe your plates to each other.'),
  ('Show them your desk or table right now, mess included.'),
  ('Tell them about a small thing that went wrong today and how you got through it.'),
  ('Find a cafe or park near them on a map and say what you would order or do there.'),
  ('Send a photo of something blue near you and ask them to find something blue near them.'),
  ('Write the first line of a story about the two of you and ask them to write the second.'),
  ('Stretch together on a call for five minutes, cameras on or off, your choice.'),
  ('Tell them one thing they do that makes your day easier, in one specific sentence.'),
  ('Buy one small thing you would give them in person and keep it for your next visit.'),
  ('Take a photo of your shoes by the door and say where you would walk with them next.'),
  ('Pick three photos from this month you want them to see and explain each in one line.'),
  ('Make a list of five places you want to visit together, in the order you would go.'),
  ('Share the last thing that made you laugh out loud, in your own words.'),
  ('Swap morning routines. Describe yours step by step, then ask for theirs.'),
  ('Leave them a voice note before bed about what you are looking forward to tomorrow.'),
  ('Write a one-paragraph review of your week as if it were a film, and send it.'),
  ('Fold a paper heart or star, take a photo of it, and tell them where it will sit.'),
  ('Ask what is on their mind this week, and listen without trying to fix it.'),
  ('Find a recipe from their home town or country and cook a simple version.'),
  ('Send a photo of the sky from your side and ask for theirs at the same moment.'),
  ('Pick a half hour this week and offer it as a call, with no agenda.'),
  ('Teach them one thing you know well, in three messages or fewer.'),
  ('Thank them for something small they did recently that you did not mention at the time.'),
  ('Choose a smell, taste, or sound that means home to you and describe it to them.')
on conflict (body) do nothing;

-- ---------------------------------------------------------------- function grants
revoke all on function
  private.require_pair(uuid), private.display_name_of(uuid), private.mark_day(uuid),
  private.release_due_voices(uuid), private.valid_sizes(jsonb), private.valid_doodle_svg(jsonb),
  private.pick_mission(uuid, uuid), private.week_start_of(uuid), private.ensure_mission(uuid, uuid),
  private.trg_wish_limit(), private.voice_readable(text)
  from public, anon, authenticated;
grant execute on function private.voice_readable(text) to authenticated;

revoke all on function
  public.queue_morning_voice(uuid, text, int), public.mark_voice_played(uuid),
  public.propose_call(uuid, timestamptz, text), public.respond_call(uuid, text), public.cancel_call(uuid),
  public.add_watch_item(uuid, text, text), public.update_watch_item(uuid, text, text, int),
  public.remove_watch_item(uuid), public.start_watch_countdown(uuid),
  public.start_ritual(uuid, text), public.join_ritual(uuid), public.end_ritual(uuid),
  public.get_my_mission(), public.swap_mission(), public.complete_mission(), public.get_partner_mission_status(),
  public.set_likes_profile(jsonb, text, text), public.get_wish_items(uuid),
  public.claim_wish(uuid), public.unclaim_wish(uuid),
  public.log_sleep_session(uuid, timestamptz, timestamptz, boolean),
  public.send_doodle(uuid, text, jsonb, text, text), public.latest_doodle_for_me()
  from public, anon;
grant execute on function
  public.queue_morning_voice(uuid, text, int), public.mark_voice_played(uuid),
  public.propose_call(uuid, timestamptz, text), public.respond_call(uuid, text), public.cancel_call(uuid),
  public.add_watch_item(uuid, text, text), public.update_watch_item(uuid, text, text, int),
  public.remove_watch_item(uuid), public.start_watch_countdown(uuid),
  public.start_ritual(uuid, text), public.join_ritual(uuid), public.end_ritual(uuid),
  public.get_my_mission(), public.swap_mission(), public.complete_mission(), public.get_partner_mission_status(),
  public.set_likes_profile(jsonb, text, text), public.get_wish_items(uuid),
  public.claim_wish(uuid), public.unclaim_wish(uuid),
  public.log_sleep_session(uuid, timestamptz, timestamptz, boolean),
  public.send_doodle(uuid, text, jsonb, text, text), public.latest_doodle_for_me()
  to authenticated;
-- svc_delete_user_content was replaced: re-assert its service-role-only grants
revoke all on function public.svc_delete_user_content(uuid) from public, anon, authenticated;
grant execute on function public.svc_delete_user_content(uuid) to service_role;
