-- Phase 1 Pro features (2026-12-04): Our soundtrack (songs), Study room (focus sessions), Draw together (live).
-- Free: 1 song a day per sender, 25-minute focus sessions, one live drawing per person. Pro: the rest.
-- Writes go only through the RPCs below. Live drawing uses its own private Realtime topic `draw:{couple}`
-- (client broadcast + presence), so clients never get write access to the server-owned `couple:{id}` topic.

-- ---------------------------------------------------------------- notification kinds + categories
alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('vibe','vibe_urgent','prompt_answered','date_match','memory_added','digest',
                  'entitlement_refresh','visit_live_activity',
                  'tap','heartbeat','tuck_in','letter_sent','letter_opened','weather_updated',
                  'hug','touch','game_round',
                  'voice','call_proposal','doodle','ritual',
                  'trial_reminder',
                  'song','focus','draw'));

create or replace function private.notify_category(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'tap' then 'hearts' when 'heartbeat' then 'hearts' when 'hug' then 'hearts' when 'touch' then 'hearts'
    when 'tuck_in' then 'hearts' when 'letter_sent' then 'hearts' when 'letter_opened' then 'hearts'
    when 'prompt_answered' then 'prompt'
    when 'voice' then 'voice'
    when 'doodle' then 'doodles' when 'memory_added' then 'doodles' when 'song' then 'doodles' when 'draw' then 'doodles'
    when 'vibe' then 'call' when 'vibe_urgent' then 'call' when 'call_proposal' then 'call'
    when 'visit_live_activity' then 'visit'
    when 'ritual' then 'rituals' when 'game_round' then 'rituals' when 'date_match' then 'rituals' when 'focus' then 'rituals'
    when 'digest' then 'digest'
    else null  -- entitlement_refresh, weather_updated, trial_reminder and anything new: never suppressed
  end
$$;

-- ---------------------------------------------------------------- tables
create table public.songs (
  id           uuid primary key,                  -- client-generated
  couple_id    uuid not null references public.couples (id) on delete cascade,
  sender_id    uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  provider     text not null check (provider in ('spotify','apple','youtube')),
  url          text not null check (char_length(url) between 12 and 500),
  title        text not null check (char_length(title) between 1 and 200),
  artist       text check (artist is null or char_length(artist) <= 200),
  art_url      text check (art_url is null or char_length(art_url) <= 500),
  note         text check (note is null or char_length(note) <= 80),
  opened_at    timestamptz,
  later_at     timestamptz,
  loved_at     timestamptz,
  created_at   timestamptz not null default now(),
  check (sender_id <> recipient_id)
);
create index songs_couple_idx on public.songs (couple_id, created_at desc);
create index songs_sender_idx on public.songs (sender_id, created_at desc);

create table public.focus_sessions (
  id          uuid primary key,                   -- client-generated
  couple_id   uuid not null references public.couples (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  task        text check (task is null or char_length(task) <= 60),
  minutes     int not null check (minutes between 5 and 180),
  started_at  timestamptz not null default now(),
  ends_at     timestamptz not null,
  ended_at    timestamptz,
  joined_id   uuid references public.focus_sessions (id) on delete set null,
  check (ends_at > started_at)
);
create index focus_sessions_couple_idx on public.focus_sessions (couple_id, started_at desc);
create index focus_sessions_user_idx on public.focus_sessions (user_id, started_at desc);

create table public.draw_sessions (
  id          uuid primary key default gen_random_uuid(),
  couple_id   uuid not null references public.couples (id) on delete cascade,
  started_by  uuid not null references auth.users (id) on delete cascade,
  free        boolean not null default false,
  started_at  timestamptz not null default now()
);
create index draw_sessions_couple_idx on public.draw_sessions (couple_id, started_at desc);

alter table public.profiles add column if not exists first_live_draw_used boolean not null default false;

-- ---------------------------------------------------------------- grants + RLS
revoke all on public.songs, public.focus_sessions, public.draw_sessions from anon, authenticated;
grant select on public.songs, public.focus_sessions, public.draw_sessions to authenticated;
grant all on public.songs, public.focus_sessions, public.draw_sessions to service_role;
alter table public.songs enable row level security;
alter table public.focus_sessions enable row level security;
alter table public.draw_sessions enable row level security;

create policy songs_select on public.songs for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy focus_sessions_select on public.focus_sessions for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy draw_sessions_select on public.draw_sessions for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));

-- ---------------------------------------------------------------- Our soundtrack
create or replace function private.valid_song_url(p_provider text, p_url text)
returns boolean language sql immutable set search_path = '' as $$
  select p_url is not null and char_length(p_url) between 12 and 500 and p_url !~ '\s'
     and case p_provider
       when 'spotify' then p_url ~ '^https://open\.spotify\.com/'
       when 'apple'   then p_url ~ '^https://(music|geo\.music)\.apple\.com/'
       when 'youtube' then p_url ~ '^https://((www|m|music)\.)?youtube\.com/' or p_url ~ '^https://youtu\.be/'
       else false end
$$;

-- Artwork may only come from the providers' own image CDNs (the partner's phone loads it).
create or replace function private.valid_song_art(p_url text)
returns boolean language sql immutable set search_path = '' as $$
  select p_url is null
      or (char_length(p_url) <= 500 and p_url !~ '\s'
          and (p_url ~ '^https://i\.scdn\.co/'
            or p_url ~ '^https://[a-z0-9-]+\.spotifycdn\.com/'
            or p_url ~ '^https://is[0-9]+-ssl\.mzstatic\.com/'
            or p_url ~ '^https://i[0-9]?\.ytimg\.com/'))
$$;

create or replace function public.send_song(
  p_client_id uuid, p_provider text, p_url text, p_title text, p_artist text, p_art_url text, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_tz text; v_today int; v_name text; v_rows int;
  v_title text := nullif(btrim(p_title), '');
  v_artist text := nullif(btrim(p_artist), '');
  v_note text := nullif(btrim(p_note), '');
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_client_id is null then perform private.err('INVALID_ID'); end if;
  perform pg_advisory_xact_lock(hashtextextended('song:' || uid::text, 0));
  if exists (select 1 from public.songs where id = p_client_id) then
    if not exists (select 1 from public.songs where id = p_client_id and sender_id = uid) then
      perform private.err('ID_CONFLICT');
    end if;
    return p_client_id; -- idempotent replay
  end if;
  if p_provider is null or p_provider not in ('spotify','apple','youtube') then perform private.err('INVALID_PROVIDER'); end if;
  if not private.valid_song_url(p_provider, p_url) then perform private.err('INVALID_URL'); end if;
  if v_title is null or char_length(v_title) > 200 then perform private.err('INVALID_TITLE'); end if;
  if v_artist is not null and char_length(v_artist) > 200 then perform private.err('INVALID_ARTIST'); end if;
  if not private.valid_song_art(p_art_url) then perform private.err('INVALID_ART'); end if;
  if v_note is not null and char_length(v_note) > 80 then perform private.err('INVALID_NOTE'); end if;
  select timezone into v_tz from public.profiles where id = uid;
  select count(*) into v_today from public.songs
   where sender_id = uid and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if v_today >= 1 then perform private.require_pro(v_couple, 'song'); end if; -- Couple Pro: more than one a day
  if v_today >= 50 then perform private.err('RATE_LIMITED'); end if;
  insert into public.songs (id, couple_id, sender_id, recipient_id, provider, url, title, artist, art_url, note)
  values (p_client_id, v_couple, uid, v_to, p_provider, p_url, v_title, v_artist, p_art_url, v_note)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return p_client_id; end if;
  perform private.broadcast(v_couple, 'song', jsonb_build_object('id', p_client_id, 'sender_id', uid, 'state', 'sent'));
  v_name := private.display_name_of(uid);
  perform private.notify_user(v_to, 'song', v_name, v_name || ' sent you a song: ' || left(v_title, 60),
    jsonb_build_object('couple_id', v_couple, 'sender_id', uid, 'song_id', p_client_id), 'song');
  return p_client_id;
end $$;

-- Recipient marks a song opened / later; either partner may love or unlove a song the other sent.
create or replace function public.mark_song(p_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; s public.songs;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  select * into s from public.songs where id = p_id and couple_id = v_couple;
  if not found or s.recipient_id <> uid then perform private.err('SONG_NOT_FOUND'); end if;
  if p_action = 'opened' then
    update public.songs set opened_at = coalesce(opened_at, now()) where id = p_id;
  elsif p_action = 'later' then
    update public.songs set later_at = coalesce(later_at, now()) where id = p_id;
  elsif p_action = 'loved' then
    update public.songs set loved_at = coalesce(loved_at, now()) where id = p_id;
  elsif p_action = 'unloved' then
    update public.songs set loved_at = null where id = p_id;
  else
    perform private.err('INVALID_ACTION');
  end if;
  perform private.broadcast(v_couple, 'song', jsonb_build_object('id', p_id, 'state', p_action));
end $$;

-- ---------------------------------------------------------------- Study room
create or replace function public.start_focus(
  p_client_id uuid, p_minutes int, p_task text, p_notify boolean, p_join uuid default null)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_ends timestamptz; v_minutes int := p_minutes; v_name text; t public.focus_sessions;
  v_task text := nullif(btrim(p_task), '');
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_client_id is null then perform private.err('INVALID_ID'); end if;
  perform pg_advisory_xact_lock(hashtextextended('focus:' || uid::text, 0));
  select * into t from public.focus_sessions where id = p_client_id;
  if found then
    if t.user_id <> uid then perform private.err('ID_CONFLICT'); end if;
    return t.ends_at; -- idempotent replay
  end if;
  if v_task is not null and char_length(v_task) > 60 then perform private.err('INVALID_TASK'); end if;
  if (select count(*) from public.focus_sessions where user_id = uid and started_at > now() - interval '24 hours') >= 40 then
    perform private.err('RATE_LIMITED');
  end if;
  if p_join is not null then
    -- join the partner's running session: same end time, free for everyone
    select * into t from public.focus_sessions
     where id = p_join and couple_id = v_couple and user_id = v_to and ended_at is null and ends_at > now();
    if not found then perform private.err('FOCUS_NOT_RUNNING'); end if;
    v_ends := t.ends_at; v_minutes := t.minutes;
  else
    if v_minutes is null or v_minutes not between 5 and 180 then perform private.err('INVALID_MINUTES'); end if;
    if v_minutes <> 25 then perform private.require_pro(v_couple, 'focus_length'); end if; -- Couple Pro: other lengths
    v_ends := now() + make_interval(mins => v_minutes);
  end if;
  -- one open session per person: close any earlier one
  update public.focus_sessions set ended_at = least(now(), ends_at)
   where user_id = uid and ended_at is null and ends_at > now();
  insert into public.focus_sessions (id, couple_id, user_id, task, minutes, ends_at, joined_id)
  values (p_client_id, v_couple, uid, v_task, v_minutes, v_ends, p_join);
  perform private.broadcast(v_couple, 'focus', jsonb_build_object(
    'id', p_client_id, 'user_id', uid, 'state', case when p_join is null then 'started' else 'joined' end, 'ends_at', v_ends));
  -- An invite to join only makes sense now: never queue it for the morning.
  if coalesce(p_notify, false) and p_join is null and not private.is_asleep(v_to) then
    v_name := private.display_name_of(uid);
    perform private.notify_user(v_to, 'focus', v_name,
      v_name || ' started focusing for ' || v_minutes || ' minutes. Join them?',
      jsonb_build_object('couple_id', v_couple, 'focus_id', p_client_id, 'user_id', uid), 'focus');
  end if;
  return v_ends;
end $$;

create or replace function public.end_focus(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_rows int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  update public.focus_sessions set ended_at = least(now(), ends_at)
   where id = p_id and user_id = uid and ended_at is null
  returning couple_id into v_couple;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return; end if; -- already ended or not mine: nothing to do
  perform private.broadcast(v_couple, 'focus', jsonb_build_object('id', p_id, 'user_id', uid, 'state', 'ended'));
end $$;

-- Minutes both partners were focusing at the same time since Monday (caller's time zone). Couple Pro.
create or replace function public.focus_week_together()
returns int language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_tz text; v_from timestamptz; v_secs numeric;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  perform private.require_pro(v_couple, 'focus_stats');
  select timezone into v_tz from public.profiles where id = uid;
  v_from := (date_trunc('week', now() at time zone v_tz)) at time zone v_tz;
  select coalesce(sum(extract(epoch from
           least(coalesce(a.ended_at, a.ends_at), coalesce(b.ended_at, b.ends_at), now())
         - greatest(a.started_at, b.started_at, v_from))), 0)
    into v_secs
    from public.focus_sessions a
    join public.focus_sessions b
      on b.couple_id = a.couple_id and b.user_id = v_to
     and b.started_at < least(coalesce(a.ended_at, a.ends_at), now())
     and a.started_at < least(coalesce(b.ended_at, b.ends_at), now())
   where a.couple_id = v_couple and a.user_id = uid
     and coalesce(a.ended_at, a.ends_at) > v_from and coalesce(b.ended_at, b.ends_at) > v_from;
  return greatest(0, floor(v_secs / 60))::int;
end $$;

-- ---------------------------------------------------------------- Draw together (live)
-- A drawing room is open for 2 hours after someone starts it. Joining an open room is always free.
create or replace function private.live_draw_open(p_couple uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.draw_sessions
                  where couple_id = p_couple and started_at > now() - interval '2 hours')
$$;

create or replace function public.start_live_draw(p_notify boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_id uuid; v_by uuid; v_free boolean := false; v_name text;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('draw:' || v_couple::text, 0));
  select id, started_by into v_id, v_by from public.draw_sessions
   where couple_id = v_couple and started_at > now() - interval '2 hours'
   order by started_at desc limit 1;
  if v_id is null then
    if not private.is_couple_premium(v_couple) then
      if exists (select 1 from public.profiles where id = uid and first_live_draw_used) then
        perform private.require_pro(v_couple, 'draw_live'); -- Couple Pro: one free live drawing per person
      end if;
      v_free := true;
      update public.profiles set first_live_draw_used = true where id = uid;
    end if;
    if (select count(*) from public.draw_sessions where started_by = uid and started_at > now() - interval '24 hours') >= 20 then
      perform private.err('RATE_LIMITED');
    end if;
    insert into public.draw_sessions (couple_id, started_by, free) values (v_couple, uid, v_free) returning id into v_id;
    v_by := uid;
  end if;
  -- Only the person who opened the room invites (or nudges) the other; joining never sends a push.
  if coalesce(p_notify, false) and v_by = uid and not private.is_asleep(v_to) then
    v_name := private.display_name_of(uid);
    perform private.notify_user(v_to, 'draw', v_name, v_name || ' wants to draw with you. Join them?',
      jsonb_build_object('couple_id', v_couple, 'draw_id', v_id, 'started_by', uid), 'draw');
  end if;
  return v_id;
end $$;

-- Live strokes, cursors and presence on `draw:{couple}`: only while a room is open (checked when the channel joins).
create policy "couple members draw live (read)"
  on realtime.messages for select to authenticated
  using (
    extension in ('broadcast', 'presence')
    and (select realtime.topic()) = 'draw:' || (select private.get_my_couple_id())::text
    and private.live_draw_open((select private.get_my_couple_id()))
  );
create policy "couple members draw live (write)"
  on realtime.messages for insert to authenticated
  with check (
    extension in ('broadcast', 'presence')
    and (select realtime.topic()) = 'draw:' || (select private.get_my_couple_id())::text
    and private.live_draw_open((select private.get_my_couple_id()))
  );

-- ---------------------------------------------------------------- function grants
revoke all on function private.valid_song_url(text, text), private.valid_song_art(text), private.live_draw_open(uuid)
  from public, anon;
grant execute on function private.live_draw_open(uuid) to authenticated; -- used inside the realtime policies
revoke all on function public.send_song(uuid, text, text, text, text, text, text), public.mark_song(uuid, text),
  public.start_focus(uuid, int, text, boolean, uuid), public.end_focus(uuid), public.focus_week_together(),
  public.start_live_draw(boolean)
  from public, anon;
grant execute on function public.send_song(uuid, text, text, text, text, text, text), public.mark_song(uuid, text),
  public.start_focus(uuid, int, text, boolean, uuid), public.end_focus(uuid), public.focus_week_together(),
  public.start_live_draw(boolean)
  to authenticated;
