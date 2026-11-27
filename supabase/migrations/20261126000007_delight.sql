-- v1.1 Delight layer: taps, heartbeats, weather, tuck-ins, hand holds, open-when letters,
-- widget tokens, countdown columns. Spec: docs/02 §9, ADR-014..021.

-- ---------------------------------------------------------------- outbox kinds
alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('vibe','vibe_urgent','prompt_answered','date_match','memory_added','digest',
                  'entitlement_refresh','visit_live_activity',
                  'tap','heartbeat','tuck_in','letter_sent','letter_opened','weather_updated'));

-- ---------------------------------------------------------------- couples: countdown
alter table public.couples
  add column countdown_started_at timestamptz,
  add column origin_city text check (origin_city is null or char_length(origin_city) <= 80),
  add column destination_city text check (destination_city is null or char_length(destination_city) <= 80);
grant update (origin_city, destination_city) on public.couples to authenticated;

create or replace function private.trg_countdown_start()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.next_visit_at is distinct from old.next_visit_at then
    new.countdown_started_at := now();
  end if;
  return new;
end $$;
create trigger couples_countdown before update on public.couples
  for each row execute function private.trg_countdown_start();

-- ---------------------------------------------------------------- validation
create or replace function private.valid_heartbeat_pattern(p jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select case
    when p is null or jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) not between 1 and 32 then false
    else not exists (
      select 1 from jsonb_array_elements(p) e
      where jsonb_typeof(e) <> 'object'
         or jsonb_typeof(e -> 't_ms') is distinct from 'number'
         or jsonb_typeof(e -> 'dur_ms') is distinct from 'number'
         or jsonb_typeof(e -> 'intensity') is distinct from 'number'
         or (e ->> 't_ms')::numeric not between 0 and 10000
         or (e ->> 'dur_ms')::numeric not between 1 and 2000
         or (e ->> 'intensity')::numeric not between 0 and 1)
  end
$$;

-- ---------------------------------------------------------------- tables
create table public.taps (
  id         uuid primary key,                 -- client-generated idempotency id
  couple_id  uuid not null references public.couples (id) on delete cascade,
  sender_id  uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index taps_couple_idx on public.taps (couple_id, created_at desc);
create index taps_sender_idx on public.taps (sender_id, created_at desc);

create table public.heartbeats (
  id         uuid primary key,
  couple_id  uuid not null references public.couples (id) on delete cascade,
  sender_id  uuid not null references auth.users (id) on delete cascade,
  pattern    jsonb not null check (private.valid_heartbeat_pattern(pattern)),
  created_at timestamptz not null default now(),
  played_at  timestamptz
);
create index heartbeats_couple_idx on public.heartbeats (couple_id, created_at desc);

create table public.user_weather (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  condition  text not null check (condition in ('clear','cloudy','rain','snow','storm','fog')),
  temp_c     numeric(4,1),
  fetched_at timestamptz not null default now()
);

create table public.tuck_ins (
  id           uuid primary key,
  couple_id    uuid not null references public.couples (id) on delete cascade,
  sender_id    uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  night_date   date not null,                  -- in the recipient's timezone
  created_at   timestamptz not null default now(),
  unique (recipient_id, night_date)
);
create index tuck_ins_couple_idx on public.tuck_ins (couple_id, created_at desc);

create table public.hand_holds (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references public.couples (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  started_at timestamptz not null,
  ended_at   timestamptz not null,
  created_at timestamptz not null default now(),
  check (ended_at >= started_at)
);
create index hand_holds_couple_idx on public.hand_holds (couple_id, created_at desc);

create table public.letters (
  id           uuid primary key default gen_random_uuid(),
  couple_id    uuid not null references public.couples (id) on delete cascade,
  author_id    uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 80),
  unlock_type  text not null check (unlock_type in ('date','feeling','reunion')),
  unlock_at    timestamptz,
  opened_at    timestamptz,
  created_at   timestamptz not null default now(),
  check (author_id <> recipient_id),
  check (unlock_type <> 'date' or unlock_at is not null)
);
create index letters_couple_idx on public.letters (couple_id, created_at desc);

create table public.letter_bodies (
  letter_id  uuid primary key references public.letters (id) on delete cascade,
  body       text check (body is null or char_length(body) <= 10000),
  media_path text,
  check (body is not null or media_path is not null)
);

create table private.widget_tokens (
  id         uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  user_id    uuid not null references auth.users (id) on delete cascade,
  device_id  text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '90 days',
  revoked_at timestamptz
);
create index widget_tokens_user_idx on private.widget_tokens (user_id, created_at desc);

create table private.together_marks (
  couple_id uuid not null references public.couples (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  marked_at timestamptz not null default now(),
  primary key (couple_id, user_id)
);

-- ---------------------------------------------------------------- grants + RLS
revoke all on public.taps, public.heartbeats, public.user_weather, public.tuck_ins,
  public.hand_holds, public.letters, public.letter_bodies from anon, authenticated;
revoke all on private.widget_tokens, private.together_marks from anon, authenticated;
grant select on public.taps, public.user_weather, public.tuck_ins to authenticated;
grant select on public.heartbeats to authenticated;
grant update (played_at) on public.heartbeats to authenticated;
grant select, insert on public.hand_holds to authenticated;
grant select, insert, delete on public.letters to authenticated;
grant select, insert on public.letter_bodies to authenticated;
grant all on public.taps, public.heartbeats, public.user_weather, public.tuck_ins,
  public.hand_holds, public.letters, public.letter_bodies to service_role;

alter table public.taps          enable row level security;
alter table public.heartbeats    enable row level security;
alter table public.user_weather  enable row level security;
alter table public.tuck_ins      enable row level security;
alter table public.hand_holds    enable row level security;
alter table public.letters       enable row level security;
alter table public.letter_bodies enable row level security;
alter table private.widget_tokens  enable row level security;
alter table private.together_marks enable row level security;

-- private helper: has the letter been opened (= unlocked)?
create or replace function private.letter_unlocked(p_letter_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select l.opened_at is not null from public.letters l where l.id = p_letter_id), false)
$$;

create or replace function private.letter_media_unlocked(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (storage.foldername(p_name))[2] = (select auth.uid())::text
      or exists (select 1 from public.letter_bodies b join public.letters l on l.id = b.letter_id
                 where b.media_path = p_name and l.recipient_id = (select auth.uid())
                   and l.opened_at is not null)
$$;

create policy taps_select on public.taps for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy heartbeats_select on public.heartbeats for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy heartbeats_played on public.heartbeats for update to authenticated
  using (couple_id = (select private.get_my_couple_id()) and sender_id <> (select auth.uid()))
  with check (couple_id = (select private.get_my_couple_id()) and sender_id <> (select auth.uid()));
create policy tuck_ins_select on public.tuck_ins for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy user_weather_select on public.user_weather for select to authenticated
  using (user_id = (select auth.uid()) or user_id = (select private.partner_id()));
create policy hand_holds_select on public.hand_holds for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy hand_holds_insert on public.hand_holds for insert to authenticated
  with check (couple_id = (select private.get_my_couple_id()) and user_id = (select auth.uid())
              and (select private.is_couple_premium(couple_id)));

create policy letters_select on public.letters for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy letters_insert on public.letters for insert to authenticated
  with check (couple_id = (select private.get_my_couple_id()) and author_id = (select auth.uid())
              and recipient_id = (select private.partner_id()) and opened_at is null
              and (select private.is_couple_premium(couple_id)));
create policy letters_delete on public.letters for delete to authenticated
  using (author_id = (select auth.uid()) and couple_id = (select private.get_my_couple_id()));

create policy letter_bodies_select on public.letter_bodies for select to authenticated
  using (exists (select 1 from public.letters l where l.id = letter_id and l.author_id = (select auth.uid()))
         or (exists (select 1 from public.letters l where l.id = letter_id and l.recipient_id = (select auth.uid()))
             and (select private.letter_unlocked(letter_id))));
create policy letter_bodies_insert on public.letter_bodies for insert to authenticated
  with check (exists (select 1 from public.letters l
                      where l.id = letter_id and l.author_id = (select auth.uid())
                        and l.couple_id = (select private.get_my_couple_id()))
              and (select private.is_couple_premium((select private.get_my_couple_id())))
              and (media_path is null
                   or media_path like (select private.get_my_couple_id())::text || '/' || (select auth.uid())::text || '/letters/%'));

-- storage: the existing memories read policy would expose {couple}/{author}/letters/* to the partner.
-- A restrictive policy narrows it: letters media only for the author, or the recipient once opened.
create policy letters_obj_select_gate on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'memories'
         or (storage.foldername(name))[3] is distinct from 'letters'
         or (select private.letter_media_unlocked(name)));

-- ---------------------------------------------------------------- internal helpers
create or replace function private.active_couple_of(p_user uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select cm.couple_id from public.couple_members cm join public.couples c on c.id = cm.couple_id
  where cm.user_id = p_user and cm.left_at is null and c.status = 'active' limit 1
$$;

create or replace function private.local_day(p_user uuid)
returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select timezone from public.profiles where id = p_user), 'UTC'))::date
$$;

create or replace function private.do_tap(p_user uuid, p_client_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_couple uuid := private.active_couple_of(p_user);
  v_to uuid; v_tz text; v_count int; v_rows int; v_name text;
begin
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  v_to := private.partner_of(v_couple, p_user);
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  select timezone, coalesce(display_name, 'Your partner') into v_tz, v_name from public.profiles where id = p_user;
  perform pg_advisory_xact_lock(hashtextextended('tap:' || p_user::text, 0));
  select count(*) into v_count from public.taps
   where sender_id = p_user and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if exists (select 1 from public.taps where id = p_client_id) then return v_count; end if; -- idempotent replay
  if v_count >= 200 then perform private.err('RATE_LIMITED'); end if;
  insert into public.taps (id, couple_id, sender_id) values (p_client_id, v_couple, p_user)
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return v_count; end if;
  v_count := v_count + 1;
  perform private.broadcast(v_couple, 'tap', jsonb_build_object(
    'sender_id', p_user, 'client_id', p_client_id, 'today_count', v_count));
  if v_count = 1 and not private.is_asleep(v_to) then
    insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key)
    values (v_to, 'tap', v_name, v_name || ' is thinking of you 💗',
            jsonb_build_object('couple_id', v_couple, 'sender_id', p_user, 'today_count', v_count), false, 'tap');
  else
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    values (v_to, 'tap', jsonb_build_object('couple_id', v_couple, 'sender_id', p_user, 'today_count', v_count),
            true, 'tap');
  end if;
  return v_count;
end $$;

create or replace function private.do_tuck_in(p_user uuid, p_client_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_couple uuid := private.active_couple_of(p_user);
  v_to uuid; v_tz text; v_night date; v_rows int; v_sleeping boolean; v_name text;
begin
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  v_to := private.partner_of(v_couple, p_user);
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  if exists (select 1 from public.tuck_ins where id = p_client_id) then return; end if; -- idempotent replay
  v_sleeping := coalesce((select v.vibe = 'sleeping' and v.created_at > now() - interval '16 hours'
                          from public.vibe_checkins v where v.couple_id = v_couple and v.user_id = v_to
                          order by v.created_at desc limit 1), false);
  if not (v_sleeping or private.is_asleep(v_to)) then perform private.err('PARTNER_NOT_SLEEPING'); end if;
  select timezone into v_tz from public.profiles where id = v_to;
  v_night := ((now() at time zone v_tz) - interval '12 hours')::date;
  insert into public.tuck_ins (id, couple_id, sender_id, recipient_id, night_date)
    values (p_client_id, v_couple, p_user, v_to, v_night) on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then perform private.err('ALREADY_TUCKED_IN'); end if;
  perform private.broadcast(v_couple, 'tuck_in', jsonb_build_object('sender_id', p_user, 'recipient_id', v_to));
  select coalesce(display_name, 'Your partner') into v_name from public.profiles where id = p_user;
  if private.is_asleep(v_to) then
    -- silent widget refresh now + digest at sleep_end (never an alert during sleep)
    perform private.notify_user(v_to, 'tuck_in', v_name, v_name || ' tucked you in 🌙',
      jsonb_build_object('couple_id', v_couple, 'sender_id', p_user), 'tuck_in');
  else
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    values (v_to, 'tuck_in', jsonb_build_object('couple_id', v_couple, 'sender_id', p_user), true, 'tuck_in');
  end if;
end $$;

-- ---------------------------------------------------------------- public RPCs
create or replace function public.send_tap(p_client_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  return private.do_tap(uid, p_client_id);
end $$;

create or replace function public.send_heartbeat(p_client_id uuid, p_pattern jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_name text; v_rows int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if not private.valid_heartbeat_pattern(p_pattern) then perform private.err('INVALID_PATTERN'); end if;
  v_couple := private.active_couple_of(uid);
  v_to := case when v_couple is null then null else private.partner_of(v_couple, uid) end;
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  insert into public.heartbeats (id, couple_id, sender_id, pattern) values (p_client_id, v_couple, uid, p_pattern)
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return p_client_id; end if;
  perform private.broadcast(v_couple, 'heartbeat', jsonb_build_object('id', p_client_id, 'sender_id', uid));
  select coalesce(display_name, 'Your partner') into v_name from public.profiles where id = uid;
  perform private.notify_user(v_to, 'heartbeat', v_name, '💓 ' || v_name || ' sent you a heartbeat',
    jsonb_build_object('couple_id', v_couple, 'heartbeat_id', p_client_id), 'heartbeat');
  return p_client_id;
end $$;

create or replace function public.tuck_in(p_client_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  perform private.do_tuck_in(uid, p_client_id);
end $$;

create or replace function public.mark_together()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  insert into private.together_marks (couple_id, user_id, marked_at) values (v_couple, uid, now())
  on conflict (couple_id, user_id) do update set marked_at = now();
end $$;

create or replace function public.open_letter(p_letter_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); l public.letters; v_ok boolean; v_name text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select * into l from public.letters where id = p_letter_id for update;
  if not found or l.recipient_id <> uid
     or l.couple_id not in (select private.get_my_readable_couple_ids()) then
    perform private.err('NOT_RECIPIENT');
  end if;
  if l.opened_at is not null then return; end if;
  v_ok := case l.unlock_type
    when 'feeling' then true
    when 'date' then now() >= l.unlock_at
    else coalesce((select c.next_visit_at <= now() from public.couples c where c.id = l.couple_id), false)
         or (select count(distinct t.user_id) from private.together_marks t
             join public.couple_members m on m.couple_id = t.couple_id and m.user_id = t.user_id and m.left_at is null
             where t.couple_id = l.couple_id and t.marked_at > now() - interval '24 hours') >= 2
  end;
  if not v_ok then perform private.err('LETTER_LOCKED'); end if;
  update public.letters set opened_at = now() where id = l.id;
  perform private.broadcast(l.couple_id, 'letter_opened', jsonb_build_object('letter_id', l.id, 'recipient_id', uid));
  select coalesce(display_name, 'Your partner') into v_name from public.profiles where id = uid;
  perform private.notify_user(l.author_id, 'letter_opened', v_name, v_name || ' opened your letter 💌',
    jsonb_build_object('couple_id', l.couple_id, 'letter_id', l.id), 'letter_opened');
end $$;

create or replace function public.mint_widget_token(p_device_id text)
returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_raw text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_device_id is null or char_length(p_device_id) not between 1 and 200 then perform private.err('INVALID_DEVICE'); end if;
  update private.widget_tokens set revoked_at = now()
   where user_id = uid and device_id = p_device_id and revoked_at is null;
  v_raw := encode(extensions.gen_random_bytes(32), 'hex');
  insert into private.widget_tokens (token_hash, user_id, device_id)
  values (encode(extensions.digest(v_raw, 'sha256'), 'hex'), uid, p_device_id);
  return v_raw;
end $$;

create or replace function public.revoke_widget_tokens()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  update private.widget_tokens set revoked_at = now() where user_id = uid and revoked_at is null;
end $$;

-- ---------------------------------------------------------------- service-role RPCs
create or replace function public.svc_widget_action(p_token_hash text, p_action text, p_client_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  select t.user_id into v_user from private.widget_tokens t
   where t.token_hash = p_token_hash and t.revoked_at is null and t.expires_at > now();
  if v_user is null then perform private.err('INVALID_TOKEN'); end if;
  if p_action = 'tap' then
    return jsonb_build_object('today_count', private.do_tap(v_user, p_client_id));
  elsif p_action = 'tuck_in' then
    perform private.do_tuck_in(v_user, p_client_id);
  else
    perform private.err('INVALID_ACTION');
  end if;
  return '{}'::jsonb;
end $$;

create or replace function public.svc_upsert_weather(p_user_id uuid, p_condition text, p_temp_c numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old text; v_couple uuid; v_to uuid;
begin
  if p_condition not in ('clear','cloudy','rain','snow','storm','fog') then perform private.err('INVALID_CONDITION'); end if;
  select condition into v_old from public.user_weather where user_id = p_user_id;
  insert into public.user_weather (user_id, condition, temp_c, fetched_at)
  values (p_user_id, p_condition, p_temp_c, now())
  on conflict (user_id) do update set condition = excluded.condition, temp_c = excluded.temp_c, fetched_at = now();
  if v_old is distinct from p_condition then
    v_couple := private.active_couple_of(p_user_id);
    if v_couple is not null then
      perform private.broadcast(v_couple, 'weather_updated', jsonb_build_object('user_id', p_user_id, 'condition', p_condition));
      v_to := private.partner_of(v_couple, p_user_id);
      if v_to is not null then
        insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
        values (v_to, 'weather_updated', jsonb_build_object('couple_id', v_couple, 'user_id', p_user_id, 'condition', p_condition),
                true, 'weather');
      end if;
    end if;
  end if;
end $$;

create or replace function public.svc_weather_targets()
returns table (user_id uuid, lat numeric, lon numeric)
language sql stable security definer set search_path = '' as $$
  select p.id, p.weather_lat, p.weather_lon
  from public.profiles p
  where p.weather_lat is not null and p.weather_lon is not null
    and private.active_couple_of(p.id) is not null
$$;

-- ---------------------------------------------------------------- letter notifications
create or replace function private.trg_letter_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform private.broadcast(new.couple_id, 'letter_sent', jsonb_build_object(
    'letter_id', new.id, 'author_id', new.author_id, 'title', new.title));
  select coalesce(display_name, 'Your partner') into v_name from public.profiles where id = new.author_id;
  perform private.notify_user(new.recipient_id, 'letter_sent', v_name, v_name || ' left you a sealed letter 💌',
    jsonb_build_object('couple_id', new.couple_id, 'letter_id', new.id), 'letter');
  return new;
end $$;
create trigger letters_after_insert after insert on public.letters
  for each row execute function private.trg_letter_after_insert();

-- ---------------------------------------------------------------- widget token revocation triggers
-- unpair (any path that sets left_at)
create or replace function private.trg_revoke_widget_on_leave()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.left_at is not null and old.left_at is null then
    update private.widget_tokens set revoked_at = now() where user_id = new.user_id and revoked_at is null;
  end if;
  return new;
end $$;
create trigger couple_members_revoke_widget after update of left_at on public.couple_members
  for each row execute function private.trg_revoke_widget_on_leave();

-- svc_delete_user_content removes all of the user's push tokens; revoke widget tokens when none remain
create or replace function private.trg_revoke_widget_on_push_clear()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.push_tokens where user_id = old.user_id) then
    update private.widget_tokens set revoked_at = now() where user_id = old.user_id and revoked_at is null;
  end if;
  return old;
end $$;
create trigger push_tokens_revoke_widget after delete on public.push_tokens
  for each row execute function private.trg_revoke_widget_on_push_clear();

-- ---------------------------------------------------------------- function grants
revoke all on function
  private.valid_heartbeat_pattern(jsonb), private.letter_unlocked(uuid), private.letter_media_unlocked(text),
  private.active_couple_of(uuid), private.local_day(uuid), private.do_tap(uuid, uuid), private.do_tuck_in(uuid, uuid),
  private.trg_countdown_start(), private.trg_letter_after_insert(), private.trg_revoke_widget_on_leave(),
  private.trg_revoke_widget_on_push_clear()
  from public, anon, authenticated;
grant execute on function private.letter_unlocked(uuid), private.letter_media_unlocked(text) to authenticated;

revoke all on function
  public.send_tap(uuid), public.send_heartbeat(uuid, jsonb), public.tuck_in(uuid), public.open_letter(uuid),
  public.mark_together(), public.mint_widget_token(text), public.revoke_widget_tokens()
  from public, anon;
grant execute on function
  public.send_tap(uuid), public.send_heartbeat(uuid, jsonb), public.tuck_in(uuid), public.open_letter(uuid),
  public.mark_together(), public.mint_widget_token(text), public.revoke_widget_tokens()
  to authenticated;

revoke all on function
  public.svc_widget_action(text, text, uuid), public.svc_upsert_weather(uuid, text, numeric), public.svc_weather_targets()
  from public, anon, authenticated;
grant execute on function
  public.svc_widget_action(text, text, uuid), public.svc_upsert_weather(uuid, text, numeric), public.svc_weather_targets()
  to service_role;
