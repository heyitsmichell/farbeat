-- Security fixes, Phase 4 batch 1 (docs/security/REPORT-2026-11-28.md).
-- A-01 A-02 A-03 A-04 A-05 A-06 A-08, B-04, C-14 (SQL), C-19, C-21 (SQL), plus a retry cap on the notification outbox.
-- Every function below is copied from its latest definition before being changed.

-- ================================================================ A-01: path columns must stay inside the owner's folder
-- memories.storage_path = {couple_id}/{user_id}/..., profiles.avatar_path = {user_id}/...; no '..', no leading '/'.
-- Added NOT VALID so old rows cannot block the deploy (new writes are checked at once). The DO blocks below
-- validate the constraints when no existing row violates them; otherwise they stay NOT VALID and the old rows need cleaning.
alter table public.memories add constraint memories_storage_path_chk check (
  storage_path is null
  or (storage_path like couple_id::text || '/' || user_id::text || '/%'
      and position('..' in storage_path) = 0 and char_length(storage_path) <= 300)) not valid;
alter table public.profiles add constraint profiles_avatar_path_chk check (
  avatar_path is null
  or (avatar_path like id::text || '/%'
      and position('..' in avatar_path) = 0 and char_length(avatar_path) <= 300)) not valid;
do $$
begin
  if not exists (select 1 from public.memories m where m.storage_path is not null
      and not (m.storage_path like m.couple_id::text || '/' || m.user_id::text || '/%'
               and position('..' in m.storage_path) = 0 and char_length(m.storage_path) <= 300)) then
    alter table public.memories validate constraint memories_storage_path_chk;
  end if;
  if not exists (select 1 from public.profiles p where p.avatar_path is not null
      and not (p.avatar_path like p.id::text || '/%'
               and position('..' in p.avatar_path) = 0 and char_length(p.avatar_path) <= 300)) then
    alter table public.profiles validate constraint profiles_avatar_path_chk;
  end if;
end $$;

-- ================================================================ A-03 (+C-08): one push token belongs to one user
-- Keep the newest row per token. Deleting a stale row can fire push_tokens_revoke_widget: a user left with no push
-- token loses their widget tokens and re-mints on next app open (acceptable, and the point for a handed-down phone).
delete from public.push_tokens p using (
  select id, row_number() over (partition by token order by created_at desc, id desc) as rn
    from public.push_tokens) d
 where p.id = d.id and d.rn > 1;
create unique index push_tokens_token_uq on public.push_tokens (token);

drop policy if exists push_tokens_all on public.push_tokens;
create policy push_tokens_select on public.push_tokens for select to authenticated
  using (user_id = (select auth.uid()));
create policy push_tokens_delete on public.push_tokens for delete to authenticated
  using (user_id = (select auth.uid()));
revoke insert, update on public.push_tokens from authenticated;

create or replace function public.register_push_token(p_token text, p_platform text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_token is null or char_length(p_token) not between 10 and 512 or p_token ~ '\s' then
    perform private.err('INVALID_TOKEN');
  end if;
  if p_platform is null or p_platform not in ('ios', 'android') then perform private.err('INVALID_PLATFORM'); end if;
  perform pg_advisory_xact_lock(hashtextextended('pushtoken:' || p_token, 0));
  -- the device now belongs to the caller: drop the same token from any other account
  delete from public.push_tokens where token = p_token and user_id <> uid;
  insert into public.push_tokens (user_id, token, platform) values (uid, p_token, p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform;
end $$;
revoke all on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;

-- ================================================================ A-08: couples.version is server-maintained
revoke update (version) on public.couples from authenticated;

-- ================================================================ A-05: bounded text and avatar upload quota
alter table public.vault_items add constraint vault_items_body_len_chk
  check (body is null or char_length(body) <= 2000) not valid;
do $$
begin
  if not exists (select 1 from public.vault_items v where char_length(v.body) > 2000) then
    alter table public.vault_items validate constraint vault_items_body_len_chk;
  end if;
end $$;

-- avatars are {user_id}/{file}: the user id is path segment 1 (storage_uploads_today reads segment 2)
create or replace function private.avatar_uploads_today()
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from storage.objects o
   where o.bucket_id = 'avatars'
     and split_part(o.name, '/', 1) = (select auth.uid())::text
     and o.created_at > now() - interval '1 day'
$$;
revoke all on function private.avatar_uploads_today() from public, anon, authenticated;
grant execute on function private.avatar_uploads_today() to authenticated;

drop policy if exists avatars_obj_insert on storage.objects;
create policy avatars_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select private.avatar_uploads_today()) < 20);

-- ================================================================ A-04: daily caps
-- vibe_checkins: 100 per user per rolling 24 h (direct client inserts, so a trigger, not an RPC).
create index if not exists vibe_checkins_user_created_idx on public.vibe_checkins (user_id, created_at desc);
create index if not exists heartbeats_sender_created_idx on public.heartbeats (sender_id, created_at desc);

create or replace function private.trg_vibe_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('vibe:' || new.user_id::text, 0));
  if (select count(*) from public.vibe_checkins v
       where v.user_id = new.user_id and v.created_at > now() - interval '24 hours') >= 100 then
    perform private.err('RATE_LIMITED');
  end if;
  return new;
end $$;
revoke all on function private.trg_vibe_before_insert() from public, anon, authenticated;
drop trigger if exists vibe_checkins_before_insert on public.vibe_checkins;
create trigger vibe_checkins_before_insert before insert on public.vibe_checkins
  for each row execute function private.trg_vibe_before_insert();

-- Urgent (ready_to_call) alerts: one per 10 minutes per sender to recipient. Extra check-ins are still saved and
-- still notify as an ordinary 'vibe' (not urgent, so they respect the sleep window); nothing is dropped or raised.
create or replace function private.trg_vibe_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_to uuid; v_name text; v_body text; v_urgent boolean;
begin
  perform private.broadcast(new.couple_id, 'vibe', jsonb_build_object(
    'user_id', new.user_id, 'vibe', new.vibe, 'note', new.note, 'created_at', new.created_at));
  v_to := private.partner_of(new.couple_id, new.user_id);
  if v_to is null then return new; end if;
  select coalesce(display_name, 'Your partner') into v_name from public.profiles where id = new.user_id;
  v_body := case new.vibe
    when 'missing_you' then 'is missing you'
    when 'busy' then 'is busy right now'
    when 'need_a_hug' then 'needs a hug'
    when 'ready_to_call' then 'is ready to call'
    else 'is sleeping' end;
  v_urgent := new.vibe = 'ready_to_call' and not exists (
    select 1 from public.notification_outbox o
     where o.recipient_id = v_to and o.kind = 'vibe_urgent'
       and o.payload ->> 'user_id' = new.user_id::text
       and o.created_at > now() - interval '10 minutes');
  perform private.notify_user(v_to,
    case when v_urgent then 'vibe_urgent' else 'vibe' end,
    v_name, v_name || ' ' || v_body,
    jsonb_build_object('couple_id', new.couple_id, 'vibe', new.vibe, 'user_id', new.user_id),
    'vibe', v_urgent);
  return new;
end $$;
revoke all on function private.trg_vibe_after_insert() from public, anon, authenticated;


-- ================================================================ A-06 + C-21: idempotent replay must be the caller's own row
-- A client id that exists but belongs to someone else raises ID_CONFLICT instead of returning success.
-- send_heartbeat also gets the A-04 daily cap (200); add_watch_item the per-couple cap (500) under a per-couple lock.

create or replace function private.do_tap(p_user uuid, p_client_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_couple uuid := private.active_couple_of(p_user);
  v_to uuid; v_tz text; v_count int; v_rows int; v_name text; v_visible boolean;
begin
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  v_to := private.partner_of(v_couple, p_user);
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  select timezone, coalesce(display_name, 'Your partner') into v_tz, v_name from public.profiles where id = p_user;
  perform pg_advisory_xact_lock(hashtextextended('tap:' || p_user::text, 0));
  select count(*) into v_count from public.taps
   where sender_id = p_user and kind = 'heart'
     and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if exists (select 1 from public.taps where id = p_client_id) then
    -- the id exists: only a replay if it is the caller's own row
    if not exists (select 1 from public.taps where id = p_client_id and sender_id = p_user) then
      perform private.err('ID_CONFLICT');
    end if;
    return v_count;
  end if; -- idempotent replay
  if v_count >= 200 then perform private.err('RATE_LIMITED'); end if;
  insert into public.taps (id, couple_id, sender_id) values (p_client_id, v_couple, p_user)
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return v_count; end if;
  v_count := v_count + 1;
  perform private.broadcast(v_couple, 'tap', jsonb_build_object(
    'sender_id', p_user, 'client_id', p_client_id, 'today_count', v_count));
  v_visible := not private.is_asleep(v_to) and (
    v_count = 1 or not exists (
      select 1 from public.notification_outbox o
       where o.recipient_id = v_to and o.kind = 'tap' and not o.silent
         and o.created_at > now() - interval '3 hours'));
  if v_visible then
    insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key)
    values (v_to, 'tap', v_name,
            case when v_count = 1 then v_name || ' is thinking of you 💗'
                 else v_name || ' sent you ' || v_count || ' hearts today 💗' end,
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
  if exists (select 1 from public.tuck_ins where id = p_client_id) then
    -- the id exists: only a replay if it is the caller's own row
    if not exists (select 1 from public.tuck_ins where id = p_client_id and sender_id = p_user) then
      perform private.err('ID_CONFLICT');
    end if;
    return;
  end if; -- idempotent replay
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

create or replace function public.send_hug(p_client_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_tz text; v_name text; v_count int; v_rows int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  v_to := case when v_couple is null then null else private.partner_of(v_couple, uid) end;
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  select timezone, coalesce(display_name, 'Your partner') into v_tz, v_name from public.profiles where id = uid;
  perform pg_advisory_xact_lock(hashtextextended('hug:' || uid::text, 0));
  if exists (select 1 from public.taps where id = p_client_id) then
    -- the id exists: only a replay if it is the caller's own row
    if not exists (select 1 from public.taps where id = p_client_id and sender_id = uid) then
      perform private.err('ID_CONFLICT');
    end if;
    return;
  end if; -- idempotent replay
  select count(*) into v_count from public.taps
   where sender_id = uid and kind = 'hug'
     and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if v_count >= 50 then perform private.err('RATE_LIMITED'); end if;
  insert into public.taps (id, couple_id, sender_id, kind) values (p_client_id, v_couple, uid, 'hug')
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return; end if;
  perform private.broadcast(v_couple, 'hug', jsonb_build_object('sender_id', uid, 'client_id', p_client_id));
  -- awake -> alert now; asleep -> silent row + one digest at sleep_end (same as heartbeats)
  perform private.notify_user(v_to, 'hug', v_name, v_name || ' sent you a hug 🤗',
    jsonb_build_object('couple_id', v_couple, 'sender_id', uid, 'client_id', p_client_id), 'hug');
end $$;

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
  if exists (select 1 from public.touches where id = p_client_id) then
    -- the id exists: only a replay if it is the caller's own row
    if not exists (select 1 from public.touches where id = p_client_id and sender_id = uid) then
      perform private.err('ID_CONFLICT');
    end if;
    return p_client_id;
  end if; -- replay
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

create or replace function public.queue_morning_voice(p_client_id uuid, p_path text, p_duration_ms int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_deliver timestamptz; v_name text; p public.profiles;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('voice:' || uid::text, 0));
  if exists (select 1 from public.morning_voices where id = p_client_id) then
    -- the id exists: only a replay if it is the caller's own row
    if not exists (select 1 from public.morning_voices where id = p_client_id and sender_id = uid) then
      perform private.err('ID_CONFLICT');
    end if;
    return p_client_id;
  end if; -- replay
  -- Couple Pro: one free morning voice per sender, then Pro
  if exists (select 1 from public.couple_members where couple_id = v_couple and user_id = uid and first_voice_used) then
    perform private.require_pro(v_couple, 'voice');
  end if;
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
  update public.couple_members set first_voice_used = true where couple_id = v_couple and user_id = uid;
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

create or replace function public.propose_call(p_client_id uuid, p_at timestamptz, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_note text := nullif(btrim(p_note), ''); v_old uuid; v_name text;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if exists (select 1 from public.call_proposals where id = p_client_id) then
    -- the id exists: only a replay if it is the caller's own row
    if not exists (select 1 from public.call_proposals where id = p_client_id and proposer_id = uid) then
      perform private.err('ID_CONFLICT');
    end if;
    return p_client_id;
  end if;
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

create or replace function public.log_sleep_session(
  p_client_id uuid, p_started_at timestamptz, p_ended_at timestamptz, p_both boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_tz text; v_count int;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if exists (select 1 from public.sleep_sessions where id = p_client_id) then
    -- the id exists: only a replay if it is the caller's own row
    if not exists (select 1 from public.sleep_sessions where id = p_client_id and started_by = uid) then
      perform private.err('ID_CONFLICT');
    end if;
    return p_client_id;
  end if;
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
  if exists (select 1 from public.doodles where id = p_client_id) then
    -- the id exists: only a replay if it is the caller's own row
    if not exists (select 1 from public.doodles where id = p_client_id and sender_id = uid) then
      perform private.err('ID_CONFLICT');
    end if;
    return p_client_id;
  end if; -- replay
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

create or replace function public.send_heartbeat(p_client_id uuid, p_pattern jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_name text; v_rows int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if not private.valid_heartbeat_pattern(p_pattern) then perform private.err('INVALID_PATTERN'); end if;
  v_couple := private.active_couple_of(uid);
  v_to := case when v_couple is null then null else private.partner_of(v_couple, uid) end;
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  if exists (select 1 from public.heartbeats where id = p_client_id) then
    if not exists (select 1 from public.heartbeats where id = p_client_id and sender_id = uid) then
      perform private.err('ID_CONFLICT');
    end if;
    return p_client_id; -- idempotent replay of the caller's own heartbeat
  end if;
  -- A-04: at most 200 heartbeats per user in any 24 h window
  perform pg_advisory_xact_lock(hashtextextended('heartbeat:' || uid::text, 0));
  if (select count(*) from public.heartbeats h
       where h.sender_id = uid and h.created_at > now() - interval '24 hours') >= 200 then
    perform private.err('RATE_LIMITED');
  end if;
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

create or replace function public.add_watch_item(p_client_id uuid, p_title text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_tz text; v_count int;
  v_title text := btrim(p_title); v_note text := nullif(btrim(p_note), ''); v_pos int;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if exists (select 1 from public.watch_items where id = p_client_id) then
    -- the id exists: only a replay if it is the caller's own row
    if not exists (select 1 from public.watch_items where id = p_client_id and added_by = uid) then
      perform private.err('ID_CONFLICT');
    end if;
    return p_client_id;
  end if;
  if v_title is null or char_length(v_title) not between 1 and 80 then perform private.err('INVALID_TITLE'); end if;
  if v_note is not null and char_length(v_note) > 80 then perform private.err('INVALID_NOTE'); end if;
  perform pg_advisory_xact_lock(hashtextextended('watch:' || uid::text, 0));
  select timezone into v_tz from public.profiles where id = uid;
  select count(*) into v_count from private.watch_log
   where user_id = uid and action = 'add'
     and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if v_count >= 30 then perform private.err('RATE_LIMITED'); end if;
  -- C-21: per-couple cap; the next position is computed under a per-couple lock (no duplicate positions)
  perform pg_advisory_xact_lock(hashtextextended('watchlist:' || v_couple::text, 0));
  if (select count(*) from public.watch_items w where w.couple_id = v_couple) >= 500 then
    perform private.err('LIST_FULL');
  end if;
  select coalesce(max(w."position"), 0) + 1 into v_pos from public.watch_items w where w.couple_id = v_couple;
  insert into public.watch_items (id, couple_id, added_by, title, note, "position")
  values (p_client_id, v_couple, uid, v_title, v_note, v_pos);
  insert into private.watch_log (user_id, action) values (uid, 'add');
  perform private.broadcast(v_couple, 'watch_item', jsonb_build_object('id', p_client_id, 'change', 'added'));
  return p_client_id;
end $$;

revoke all on function private.do_tap(uuid, uuid), private.do_tuck_in(uuid, uuid) from public, anon, authenticated;
revoke all on function
  public.send_hug(uuid), public.send_touch(uuid, uuid), public.queue_morning_voice(uuid, text, int),
  public.propose_call(uuid, timestamptz, text), public.log_sleep_session(uuid, timestamptz, timestamptz, boolean),
  public.send_doodle(uuid, text, jsonb, text, text), public.send_heartbeat(uuid, jsonb),
  public.add_watch_item(uuid, text, text)
  from public, anon;
grant execute on function
  public.send_hug(uuid), public.send_touch(uuid, uuid), public.queue_morning_voice(uuid, text, int),
  public.propose_call(uuid, timestamptz, text), public.log_sleep_session(uuid, timestamptz, timestamptz, boolean),
  public.send_doodle(uuid, text, jsonb, text, text), public.send_heartbeat(uuid, jsonb),
  public.add_watch_item(uuid, text, text)
  to authenticated;

-- ================================================================ A-02 (option a, ADR-023): ex-partner reads only their own rows
-- After unpair (couple 'archived', inside the 30-day window) each person reads only rows they authored, plus the
-- shared memories. Sealed letters stay sealed. couples / couple_members stay readable (metadata). Active couples unchanged.
create or replace function private.get_my_active_couple_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select cm.couple_id
  from public.couple_members cm
  join public.couples c on c.id = cm.couple_id
  where cm.user_id = (select auth.uid())
    and cm.left_at is null and c.status in ('pending', 'active')
$$;
create or replace function private.get_my_archived_couple_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select cm.couple_id
  from public.couple_members cm
  join public.couples c on c.id = cm.couple_id
  where cm.user_id = (select auth.uid())
    and c.status = 'archived' and c.archived_at > now() - interval '30 days'
$$;
revoke all on function private.get_my_active_couple_ids(), private.get_my_archived_couple_ids() from public, anon, authenticated;
grant execute on function private.get_my_active_couple_ids(), private.get_my_archived_couple_ids() to authenticated;

-- Rewritten SELECT policies: active couple, OR archived couple and the row is yours.
-- memories_select keeps get_my_readable_couple_ids (shared memories stay readable by both). Not changed:
-- couples, couple_members, couple_prompts (metadata), date_swipes / user_missions (own rows only).
drop policy if exists vibes_select on public.vibe_checkins;
create policy vibes_select on public.vibe_checkins for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and user_id = (select auth.uid())));
drop policy if exists taps_select on public.taps;
create policy taps_select on public.taps for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and sender_id = (select auth.uid())));
drop policy if exists heartbeats_select on public.heartbeats;
create policy heartbeats_select on public.heartbeats for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and sender_id = (select auth.uid())));
drop policy if exists tuck_ins_select on public.tuck_ins;
create policy tuck_ins_select on public.tuck_ins for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and sender_id = (select auth.uid())));
drop policy if exists hand_holds_select on public.hand_holds;
create policy hand_holds_select on public.hand_holds for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and user_id = (select auth.uid())));
drop policy if exists letters_select on public.letters;
create policy letters_select on public.letters for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and author_id = (select auth.uid())));
drop policy if exists touch_patterns_select on public.touch_patterns;
create policy touch_patterns_select on public.touch_patterns for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and created_by = (select auth.uid())));
drop policy if exists touches_select on public.touches;
create policy touches_select on public.touches for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and sender_id = (select auth.uid())));
drop policy if exists cargo_items_select on public.cargo_items;
create policy cargo_items_select on public.cargo_items for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and earned_by = (select auth.uid())));
drop policy if exists game_rounds_select on public.game_rounds;
create policy game_rounds_select on public.game_rounds for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and asker_id = (select auth.uid())));
drop policy if exists call_proposals_select on public.call_proposals;
create policy call_proposals_select on public.call_proposals for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and proposer_id = (select auth.uid())));
drop policy if exists watch_items_select on public.watch_items;
create policy watch_items_select on public.watch_items for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and added_by = (select auth.uid())));
drop policy if exists ritual_sessions_select on public.ritual_sessions;
create policy ritual_sessions_select on public.ritual_sessions for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and started_by = (select auth.uid())));
drop policy if exists wish_items_select on public.wish_items;
create policy wish_items_select on public.wish_items for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and owner_id = (select auth.uid())));
drop policy if exists sleep_sessions_select on public.sleep_sessions;
create policy sleep_sessions_select on public.sleep_sessions for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and started_by = (select auth.uid())));
drop policy if exists doodles_select on public.doodles;
create policy doodles_select on public.doodles for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and sender_id = (select auth.uid())));
drop policy if exists prompt_reactions_select on public.prompt_reactions;
create policy prompt_reactions_select on public.prompt_reactions for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and reactor_id = (select auth.uid())));
drop policy if exists morning_voices_select on public.morning_voices;
create policy morning_voices_select on public.morning_voices for select to authenticated
  using ((couple_id in (select private.get_my_active_couple_ids())
          and (sender_id = (select auth.uid())
               or (recipient_id = (select auth.uid()) and deliver_after <= now() and superseded_at is null)))
         or (couple_id in (select private.get_my_archived_couple_ids()) and sender_id = (select auth.uid())));
drop policy if exists vault_select on public.vault_items;
create policy vault_select on public.vault_items for select to authenticated
  using ((couple_id in (select private.get_my_active_couple_ids())
          or (couple_id in (select private.get_my_archived_couple_ids()) and created_by = (select auth.uid())))
         and (secret_gift_for_user_id is null or secret_gift_for_user_id <> (select auth.uid())));
drop policy if exists responses_select on public.prompt_responses;
create policy responses_select on public.prompt_responses for select to authenticated
  using (user_id = (select auth.uid())
         or (couple_id in (select private.get_my_active_couple_ids())
             and (select private.has_answered(couple_prompt_id))));
-- date matches mix both people's swipes, so they are active-couple only (the person's own swipes stay readable)
drop policy if exists matches_select on public.date_matches;
create policy matches_select on public.date_matches for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids()));

-- recipient-side reads of letter bodies and letter media need an ACTIVE couple (the author keeps their own)
drop policy if exists letter_bodies_select on public.letter_bodies;
create policy letter_bodies_select on public.letter_bodies for select to authenticated
  using (exists (select 1 from public.letters l where l.id = letter_id and l.author_id = (select auth.uid()))
         or (exists (select 1 from public.letters l where l.id = letter_id and l.recipient_id = (select auth.uid())
                       and l.couple_id in (select private.get_my_active_couple_ids()))
             and (select private.letter_unlocked(letter_id))));

create or replace function private.letter_media_unlocked(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (storage.foldername(p_name))[2] = (select auth.uid())::text
      or exists (select 1 from public.letter_bodies b join public.letters l on l.id = b.letter_id
                 where b.media_path = p_name and l.recipient_id = (select auth.uid())
                   and l.opened_at is not null
                   and l.couple_id in (select private.get_my_active_couple_ids()))
$$;
create or replace function private.voice_readable(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (storage.foldername(p_name))[2] = (select auth.uid())::text
      or exists (select 1 from public.morning_voices v
                 where v.storage_path = p_name and v.recipient_id = (select auth.uid())
                   and v.deliver_after <= now() and v.superseded_at is null
                   and v.couple_id in (select private.get_my_active_couple_ids()))
$$;
revoke all on function private.letter_media_unlocked(text), private.voice_readable(text) from public, anon, authenticated;
grant execute on function private.letter_media_unlocked(text), private.voice_readable(text) to authenticated;

-- doodle files: both partners while active; after archive only your own folder. memories_obj_select is unchanged
-- (shared memories stay readable by both).
drop policy if exists doodles_obj_select on storage.objects;
create policy doodles_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'doodles'
         and ((storage.foldername(name))[1] in (select c::text from private.get_my_active_couple_ids() c)
              or ((storage.foldername(name))[1] in (select c::text from private.get_my_archived_couple_ids() c)
                  and (storage.foldername(name))[2] = (select auth.uid())::text)));

-- ================================================================ B-04: widget tokens, at most 5 active per user
create or replace function public.mint_widget_token(p_device_id text)
returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_raw text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_device_id is null or char_length(p_device_id) not between 1 and 200 then perform private.err('INVALID_DEVICE'); end if;
  perform pg_advisory_xact_lock(hashtextextended('widgettok:' || uid::text, 0));
  update private.widget_tokens set revoked_at = now()
   where user_id = uid and device_id = p_device_id and revoked_at is null;
  -- keep the 4 newest other active tokens, so the new one makes 5; older ones are revoked
  update private.widget_tokens set revoked_at = now()
   where id in (select t.id from private.widget_tokens t
                 where t.user_id = uid and t.revoked_at is null
                 order by t.created_at desc offset 4);
  v_raw := encode(extensions.gen_random_bytes(32), 'hex');
  insert into private.widget_tokens (token_hash, user_id, device_id, created_at)
  values (encode(extensions.digest(v_raw, 'sha256'), 'hex'), uid, p_device_id, clock_timestamp());
  return v_raw;
end $$;
revoke all on function public.mint_widget_token(text) from public, anon;
grant execute on function public.mint_widget_token(text) to authenticated;

-- ================================================================ C-14 (SQL part) + outbox retry cap
alter table public.notification_outbox add column if not exists attempts int not null default 0;
alter table public.revenuecat_webhook_events add column if not exists claimed_at timestamptz;

-- webhook retries: a real claim, so overlapping 5-minute cron runs do not process the same events.
-- Same name, args and return shape; a claim lasts 4 minutes.
create or replace function public.svc_pending_webhook_events(p_limit int)
returns setof public.revenuecat_webhook_events
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with sel as (
    select e.event_id from public.revenuecat_webhook_events e
    where ((e.status = 'failed' and e.attempts < 8)
        or (e.status = 'received' and e.received_at < now() - interval '2 minutes'))
      and (e.claimed_at is null or e.claimed_at < now() - interval '4 minutes')
    order by e.received_at
    limit greatest(p_limit, 0)
    for update skip locked
  ), upd as (
    update public.revenuecat_webhook_events e set claimed_at = now()
    from sel where e.event_id = sel.event_id
    returning e.*
  )
  select * from upd order by upd.received_at;
end $$;

-- entitlement refreshes: svc_claim_entitlement_refreshes is unchanged (it still sets sent_at/claimed_at at claim, so
-- the current edge function keeps working). A failed refresh is put back with svc_release_entitlement_refresh.
-- After 5 failed attempts the row stays sent (given up) so it cannot loop forever.
create or replace function public.svc_release_entitlement_refresh(p_ids uuid[])
returns void language sql security definer set search_path = '' as $$
  update public.notification_outbox o
     set attempts = o.attempts + 1,
         sent_at = case when o.attempts + 1 >= 5 then coalesce(o.sent_at, now()) else null end,
         claimed_at = case when o.attempts + 1 >= 5 then o.claimed_at else null end
   where o.id = any (p_ids) and o.kind = 'entitlement_refresh'
$$;

-- push notifications: count each claim and stop claiming a row after 6 attempts (it stays unsent).
-- Signature and return shape are unchanged.
create or replace function public.svc_claim_due_notifications(p_limit int)
returns table (id uuid, recipient_id uuid, tokens text[], title text, body text, data jsonb, silent boolean, collapse_key text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with sel as (
    select o.id from public.notification_outbox o
    where o.sent_at is null and o.deliver_after <= now()
      and o.kind <> 'entitlement_refresh'
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and o.attempts < 6
    order by o.deliver_after
    limit greatest(p_limit, 0)
    for update skip locked
  ), upd as (
    update public.notification_outbox o set claimed_at = now(), attempts = o.attempts + 1
    from sel where o.id = sel.id
    returning o.id, o.recipient_id, o.kind, o.title, o.body, o.payload, o.silent, o.collapse_key
  )
  select u.id, u.recipient_id,
         coalesce((select array_agg(t.token) from public.push_tokens t where t.user_id = u.recipient_id), '{}'::text[]),
         u.title, u.body,
         u.payload || jsonb_build_object('kind', u.kind),
         u.silent, u.collapse_key
  from upd u;
end $$;

revoke all on function
  public.svc_pending_webhook_events(int), public.svc_release_entitlement_refresh(uuid[]),
  public.svc_claim_due_notifications(int)
  from public, anon, authenticated;
grant execute on function
  public.svc_pending_webhook_events(int), public.svc_release_entitlement_refresh(uuid[]),
  public.svc_claim_due_notifications(int)
  to service_role;


-- ================================================================ A-02: open_letter rejects archived couples
-- (an archived couple is not in the active list, so the recipient gets NOT_RECIPIENT and the author is not notified)

create or replace function public.open_letter(p_letter_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); l public.letters; v_ok boolean; v_name text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select * into l from public.letters where id = p_letter_id for update;
  if not found or l.recipient_id <> uid
     or l.couple_id not in (select private.get_my_active_couple_ids()) then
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

-- ================================================================ A-01: svc_delete_user_content stops trusting client path columns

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
  delete from public.push_tokens      where user_id = p_user_id;
  update public.profiles set avatar_path = null where id = p_user_id;
  return v_paths;
end $$;

-- ================================================================ C-19: invite RPCs serialised per user

create or replace function public.create_invite()
returns table (couple_id uuid, invite_code text, invite_expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  c public.couples;
  v_tz text;
  v_code text;
  tries int := 0;
  v_new uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  perform pg_advisory_xact_lock(hashtextextended('invite:' || uid::text, 0));
  select cc.* into c from public.couple_members m join public.couples cc on cc.id = m.couple_id
   where m.user_id = uid and m.left_at is null and cc.status in ('pending', 'active');
  if found then
    if c.status = 'active' then perform private.err('ALREADY_PAIRED'); end if;
    if c.invite_expires_at > now() then
      return query select c.id, c.invite_code, c.invite_expires_at; return;
    end if;
    return query select * from public.rotate_invite(); return;
  end if;
  select timezone into v_tz from public.profiles where id = uid;
  loop
    begin
      v_code := private.generate_invite_code();
      insert into public.couples (status, invite_code, invite_expires_at, created_by, anchor_timezone)
      values ('pending', v_code, now() + interval '24 hours', uid, coalesce(v_tz, 'UTC'))
      returning * into c;
      exit;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 10 then raise; end if;
    end;
  end loop;
  v_new := c.id;
  begin
    insert into public.couple_members (couple_id, user_id, role) values (c.id, uid, 'owner');
  exception when unique_violation then
    -- lost a race (couple_members_one_active_uq): drop the orphan couple and return the invite the user already has
    delete from public.couples where id = v_new;
    select cc.* into c from public.couple_members m join public.couples cc on cc.id = m.couple_id
     where m.user_id = uid and m.left_at is null and cc.status in ('pending', 'active');
    if found and c.status = 'pending' and c.invite_expires_at > now() then
      return query select c.id, c.invite_code, c.invite_expires_at; return;
    elsif found and c.status = 'active' then
      perform private.err('ALREADY_PAIRED');
    end if;
    raise;
  end;
  return query select c.id, c.invite_code, c.invite_expires_at;
end $$;

create or replace function public.join_couple_by_code(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_ip text;
  v_hdr text;
  v_fail int;
  v_ip_fail int;
  tgt public.couples;
  v_owner uuid;
  tomb private.invite_tombstones;
  mine public.couples;
  v_active_other uuid;
  v_a uuid; v_b uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  -- C-19: serialise this user's attempts so the 5-guess limiter below cannot be raced by a parallel burst
  perform pg_advisory_xact_lock(hashtextextended('invite:' || uid::text, 0));
  v_hdr := nullif(current_setting('request.headers', true), '');
  if v_hdr is not null then
    begin
      v_ip := nullif(btrim(split_part(coalesce((v_hdr::json)->>'x-forwarded-for', ''), ',', 1)), '');
    exception when others then v_ip := null; end;
  end if;

  select count(*) filter (where a.user_id = uid),
         count(*) filter (where v_ip is not null and a.ip = v_ip)
    into v_fail, v_ip_fail
    from private.invite_attempts a
   where a.created_at > now() - interval '60 minutes'
     and (a.user_id = uid or (v_ip is not null and a.ip = v_ip));
  if v_fail >= 5 or v_ip_fail >= 50 then perform private.err('RATE_LIMITED'); end if;

  -- pre-lookup to learn the owner for lock ordering
  select * into tgt from public.couples where invite_code = v_code and status = 'pending';
  if found then v_owner := tgt.created_by;
  else
    select * into tomb from private.invite_tombstones where code = v_code;
    if found then v_owner := tomb.owner_id; end if;
  end if;

  if v_owner is not null then
    v_a := least(uid, v_owner); v_b := greatest(uid, v_owner);
    perform pg_advisory_xact_lock(hashtextextended(v_a::text, 0));
    if v_b <> v_a then perform pg_advisory_xact_lock(hashtextextended(v_b::text, 0)); end if;
  end if;

  select * into tgt from public.couples where invite_code = v_code and status = 'pending' for update;
  if not found then
    -- idempotent resolution: code already consumed and the caller is in that couple
    select * into tomb from private.invite_tombstones where code = v_code;
    if found and exists (select 1 from public.couple_members m
                         where m.couple_id = tomb.couple_id and m.user_id = uid and m.left_at is null) then
      return tomb.couple_id;
    end if;
    insert into private.invite_attempts (user_id, ip) values (uid, v_ip);
    return null; -- INVITE_NOT_FOUND
  end if;

  if exists (select 1 from public.couple_members m where m.couple_id = tgt.id and m.user_id = uid) then
    perform private.err('SELF_INVITE');
  end if;
  if tgt.invite_expires_at is null or tgt.invite_expires_at < now() then
    insert into private.invite_attempts (user_id, ip) values (uid, v_ip);
    return null; -- INVITE_EXPIRED
  end if;
  if (select count(*) from public.couple_members m where m.couple_id = tgt.id and m.left_at is null) >= 2 then
    perform private.err('COUPLE_FULL');
  end if;

  select cc.* into mine from public.couple_members m join public.couples cc on cc.id = m.couple_id
   where m.user_id = uid and m.left_at is null and cc.status in ('pending', 'active');
  if found then
    if mine.status = 'active' then perform private.err('ALREADY_PAIRED'); end if;
    if mine.invite_code is not null then
      insert into private.invite_tombstones (code, couple_id, owner_id) values (mine.invite_code, tgt.id, uid)
      on conflict (code) do update set couple_id = excluded.couple_id, owner_id = excluded.owner_id, created_at = now();
    end if;
    delete from public.couples where id = mine.id; -- cascades members
  end if;

  insert into public.couple_members (couple_id, user_id, role) values (tgt.id, uid, 'partner');
  insert into private.invite_tombstones (code, couple_id, owner_id) values (tgt.invite_code, tgt.id, tgt.created_by)
  on conflict (code) do update set couple_id = excluded.couple_id, owner_id = excluded.owner_id, created_at = now();
  update public.couples set status = 'active', invite_code = null, invite_expires_at = null where id = tgt.id;
  perform private.recompute_couple_premium(tgt.id);
  return tgt.id;
end $$;

revoke all on function public.open_letter(uuid), public.create_invite(), public.join_couple_by_code(text)
  from public, anon;
grant execute on function public.open_letter(uuid), public.create_invite(), public.join_couple_by_code(text)
  to authenticated;
revoke all on function public.svc_delete_user_content(uuid) from public, anon, authenticated;
grant execute on function public.svc_delete_user_content(uuid) to service_role;
