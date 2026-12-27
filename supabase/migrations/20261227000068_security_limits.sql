-- Security limits (review 2026-12-27, part 2 of CONTRACT-security-fixes-2026-12-27.md).
-- Every function below starts from its last definition; only the noted rule changes.

-- 2.1 R2-A-03: sizes are checked before any loop over points, and arrays are built with jsonb_agg.
create or replace function private.valid_game_drawing(p jsonb)
returns boolean language plpgsql immutable security definer set search_path = '' as $$
declare
  s jsonb; pt jsonb; v_strokes jsonb; v_norm jsonb;
begin
  if p is null or jsonb_typeof(p)<>'object' or (p - 'strokes' - 'fills')<>'{}'::jsonb then return false; end if;
  if jsonb_typeof(p->'strokes') is distinct from 'array' then return false; end if;
  if p ? 'fills' and jsonb_typeof(p->'fills') is distinct from 'array' then return false; end if;
  if jsonb_array_length(p->'strokes') > 200 then return false; end if;
  for s in select value from jsonb_array_elements(p->'strokes') loop
    if jsonb_typeof(s->'points') is distinct from 'array' then return false; end if;
    if jsonb_array_length(s->'points') not between 1 and 500 then return false; end if;
  end loop;
  for s in select value from jsonb_array_elements(p->'strokes') loop
    for pt in select value from jsonb_array_elements(s->'points') loop
      if jsonb_typeof(pt)<>'array' or jsonb_array_length(pt) not between 2 and 3
         or jsonb_typeof(pt->0) is distinct from 'number' or jsonb_typeof(pt->1) is distinct from 'number'
         or (jsonb_array_length(pt)=3 and jsonb_typeof(pt->2) is distinct from 'number') then return false; end if;
    end loop;
  end loop;
  select coalesce(jsonb_agg(jsonb_set(e.s, '{points}',
           (select jsonb_agg(jsonb_build_array(q.pt->0, q.pt->1) order by q.n)
              from jsonb_array_elements(e.s->'points') with ordinality q(pt, n))) order by e.n), '[]'::jsonb)
    into v_strokes from jsonb_array_elements(p->'strokes') with ordinality e(s, n);
  v_norm:=jsonb_build_object('strokes',v_strokes,'fills',coalesce(p->'fills','[]'::jsonb));
  return private.valid_doodle_svg(v_norm);
end $$;

-- 2.2 R2-A-04: draw pushes pause for 5 minutes; morning voices have a daily limit.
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
  if coalesce(p_notify, false) and v_by = uid and not private.is_asleep(v_to)
     -- R2-A-04: at most one draw push from this couple to the partner in 5 minutes
     and not exists (select 1 from public.notification_outbox o
                      where o.recipient_id = v_to and o.kind = 'draw' and o.payload ->> 'couple_id' = v_couple::text
                        and o.created_at > now() - interval '5 minutes') then
    v_name := private.display_name_of(uid);
    perform private.notify_user(v_to, 'draw', v_name, v_name || ' wants to draw with you. Join them?',
      jsonb_build_object('couple_id', v_couple, 'draw_id', v_id, 'started_by', uid), 'draw');
  end if;
  return v_id;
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
  -- R2-A-04: 30 morning voices per sender in 24 hours
  if (select count(*) from public.morning_voices where sender_id = uid and created_at > now() - interval '24 hours') >= 30 then
    perform private.err('RATE_LIMITED');
  end if;
  -- Couple Pro: one free morning voice per sender, then Pro
  if exists (select 1 from public.profiles where id = uid and first_voice_used) then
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
  update public.profiles set first_voice_used = true where id = uid;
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

-- 2.3 R2-A-05, R2-B-08: the preview hides a block the same way joining does.
create or replace function public.peek_invite(p_code text)
returns table (inviter_name text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_ip text;
  v_hdr text;
  v_fail int;
  v_ip_fail int;
  tgt public.couples;
  tomb private.invite_tombstones;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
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

  select * into tgt from public.couples c where c.invite_code = v_code and c.status = 'pending';
  if not found then
    -- already consumed by the caller's own couple: nothing to show, and not a failed guess
    select * into tomb from private.invite_tombstones t where t.code = v_code;
    if found and exists (select 1 from public.couple_members m
                         where m.couple_id = tomb.couple_id and m.user_id = uid and m.left_at is null) then
      return;
    end if;
    insert into private.invite_attempts (user_id, ip) values (uid, v_ip);
    return; -- INVITE_NOT_FOUND
  end if;

  -- R2-A-05: whoever was blocked by the inviter only ever sees an unknown code, expired or not
  if exists (select 1 from private.blocks b where b.blocker_id = tgt.created_by and b.blocked_id = uid) then
    insert into private.invite_attempts (user_id, ip) values (uid, v_ip);
    return; -- INVITE_NOT_FOUND
  end if;

  if exists (select 1 from public.couple_members m where m.couple_id = tgt.id and m.user_id = uid) then
    perform private.err('SELF_INVITE');
  end if;
  if tgt.invite_expires_at is null or tgt.invite_expires_at < now() then
    insert into private.invite_attempts (user_id, ip) values (uid, v_ip);
    return query select p.display_name, coalesce(tgt.invite_expires_at, now() - interval '1 second')
      from public.profiles p where p.id = tgt.created_by; -- INVITE_EXPIRED (expires_at in the past)
    return;
  end if;
  if exists (select 1 from public.couple_members m join public.couples c on c.id = m.couple_id
              where m.user_id = uid and m.left_at is null and c.status = 'active') then
    perform private.err('ALREADY_PAIRED');
  end if;

  return query select p.display_name, tgt.invite_expires_at from public.profiles p where p.id = tgt.created_by;
end $$;

-- 2.4 R2-A-06, R2-B-09: the free daily limit follows the time zone, so a 24 hour limit backs it.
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
  -- Couple Pro: more than one a day. R2-A-06: also at most 2 in any 24 hours, so changing the time zone does not help.
  if v_today >= 1
     or (select count(*) from public.songs where sender_id = uid and created_at > now() - interval '24 hours') >= 2 then
    perform private.require_pro(v_couple, 'song');
  end if;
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
  if not private.is_asleep(v_to) then -- widget refresh; the asleep path already queued a silent row
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    values (v_to, 'song', jsonb_build_object('couple_id', v_couple, 'sender_id', uid, 'song_id', p_client_id), true, 'song_refresh');
  end if;
  return p_client_id;
end $$;

-- 2.5 R2-B-09: a video counts as sent unless it was taken back before it was watched.
create or replace function private.videos_sent_today(p_user uuid, p_couple uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.videos v join public.profiles p on p.id = v.sender_id
   where v.sender_id = p_user and v.couple_id = p_couple and not v.is_reply and (v.gone_at is null or v.watched_at is not null)
     and (v.created_at at time zone p.timezone)::date = (now() at time zone p.timezone)::date
$$;

-- May a free person send one more normal video? None yet on their local day, and fewer than 2 in any 24 hours.
create function private.video_free_left(p_user uuid, p_couple uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.videos_sent_today(p_user, p_couple) = 0
     and (select count(*) from public.videos v
           where v.sender_id = p_user and v.couple_id = p_couple and not v.is_reply
             and (v.gone_at is null or v.watched_at is not null)
             and v.created_at > now() - interval '24 hours') < 2
$$;
revoke all on function private.video_free_left(uuid, uuid) from public, anon, authenticated;

create or replace function public.send_video(p_client_id uuid, p_path text, p_duration_ms int, p_note text, p_reply_to uuid, p_can_save boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_name text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_reply boolean := false;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_client_id is null then perform private.err('INVALID_ARGS'); end if;
  perform pg_advisory_xact_lock(hashtextextended('video:' || uid::text, 0));
  if exists (select 1 from public.videos where id = p_client_id) then
    if exists (select 1 from public.videos where id = p_client_id and sender_id = uid) then return p_client_id; end if;
    perform private.err('ID_CONFLICT');
  end if;
  if not private.video_on(v_couple) then perform private.err('VIDEO_OFF'); end if;
  if not private.video_sending(v_couple) then perform private.err('VIDEO_PAUSED'); end if;
  if p_duration_ms is null or p_duration_ms not between 1000 and 61000 then perform private.err('INVALID_DURATION'); end if;
  if char_length(coalesce(v_note, '')) > 80 then perform private.err('INVALID_CAPTION'); end if;
  if p_path is null or p_path !~ ('^' || v_couple::text || '/' || uid::text || '/[0-9a-f-]{36}\.(mp4|mov)$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'videos' and o.name = p_path)
     or exists (select 1 from public.videos v where v.storage_path = p_path) then perform private.err('INVALID_PATH'); end if;
  if p_reply_to is not null and not exists (select 1 from public.videos v
       where v.id = p_reply_to and v.couple_id = v_couple and v.recipient_id = uid) then perform private.err('VIDEO_NOT_FOUND'); end if;
  if (select count(*) from public.videos v where v.sender_id = uid and v.created_at > now() - interval '24 hours') >= 50 then
    perform private.err('RATE_LIMITED');
  end if;
  -- a reply is free up to 3 times per video, while the video replied to is still live
  v_reply := p_reply_to is not null
    and exists (select 1 from public.videos v where v.id = p_reply_to and private.video_live(v))
    and (select count(*) from public.videos v where v.sender_id = uid and v.reply_to = p_reply_to and v.is_reply
           and (v.gone_at is null or v.watched_at is not null)) < 3;
  if not v_reply and not private.is_couple_premium(v_couple) and not private.video_free_left(uid, v_couple) then
    perform private.err('VIDEO_LIMIT');
  end if;
  insert into public.videos (id, couple_id, sender_id, recipient_id, storage_path, duration_ms, note, reply_to, is_reply, can_save)
  values (p_client_id, v_couple, uid, v_to, p_path, p_duration_ms, v_note, p_reply_to, v_reply, coalesce(p_can_save, true));
  v_name := private.display_name_of(uid);
  insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key)
  values (v_to, 'video', v_name, v_name || ' sent you a video',
          jsonb_build_object('couple_id', v_couple, 'sender_id', uid, 'video_id', p_client_id), false, 'video');
  perform private.broadcast(v_couple, 'video', jsonb_build_object('id', p_client_id, 'sender_id', uid));
  return p_client_id;
end $$;

create or replace function public.get_video_state()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_pro boolean;
begin
  select o_couple into v_couple from private.require_pair(uid);
  v_pro := private.is_couple_premium(v_couple);
  return jsonb_build_object('enabled', private.video_on(v_couple),
    'paused', (select s.paused from private.storage_watch s where s.id = 1), 'premium', v_pro,
    'can_send', v_pro or private.video_free_left(uid, v_couple),
    'kept', (select count(*) from public.videos v where v.couple_id = v_couple and v.kept_at is not null and v.gone_at is null));
end $$;

-- 2.6 R2-A-07: the Live Activity token belongs to one device, and to one account.
drop function public.set_live_activity_token(text);
create function public.set_live_activity_token(p_token text, p_push_token text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_id uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_token is null or char_length(p_token) not between 64 and 200 or p_token !~ '^[0-9a-fA-F]+$' then
    perform private.err('INVALID_TOKEN');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lapush:' || p_token, 0));
  if p_push_token is not null then
    select id into v_id from public.push_tokens where user_id = uid and token = p_push_token;
  else
    select id into v_id from public.push_tokens where user_id = uid and platform = 'ios'
     order by created_at desc, id limit 1;
  end if;
  update public.push_tokens set live_activity_push_to_start_token = null
   where live_activity_push_to_start_token = p_token and id is distinct from v_id;
  if v_id is null then return false; end if;
  update public.push_tokens set live_activity_push_to_start_token = p_token where id = v_id;
  return true;
end $$;
revoke all on function public.set_live_activity_token(text, text) from public, anon;
grant execute on function public.set_live_activity_token(text, text) to authenticated;

-- 2.7 R2-A-08: old listening sessions are Pro history.
create or replace function public.end_listen(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; s public.listen_sessions; v_plays jsonb; v_summary jsonb;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  select * into s from public.listen_sessions where id=p_session_id and couple_id=v_couple for update;
  if not found then perform private.err('LISTEN_NOT_OPEN'); end if;
  if s.ended_at is not null then
    select summary into v_summary from private.listen_end_summaries where session_id=s.id;
    if found then return v_summary; end if;
    -- R2-A-08: after 2 days the saved summary is gone; building it again is listening history
    if s.ended_at < now() - interval '2 days' then perform private.require_pro(v_couple, 'listen_history'); end if;
    select coalesce(jsonb_agg(jsonb_build_object('video_id',p.video_id,'title',p.title,'thumb',p.thumb,'note',p.note,'added_by',p.added_by,'outcome',p.outcome)
      order by p.played_at,p.id),'[]'::jsonb) into v_plays from public.listen_plays p where p.session_id=s.id;
    v_summary:=jsonb_build_object('session_id',s.id,'started_at',coalesce(s.began_at,s.started_at),'ended_at',s.ended_at,'plays',v_plays);
    insert into private.listen_end_summaries(session_id,summary) values(s.id,v_summary) on conflict(session_id) do nothing;
    return v_summary;
  end if;
  -- the same for a room nobody closed: it ended on its own 2 hours after it started
  if private.listen_effective_end(s.ended_at, s.started_at) < now() - interval '2 days' then
    perform private.require_pro(v_couple, 'listen_history');
  end if;
  perform private.record_listen_write('end_listen',100);
  update public.listen_sessions set ended_at=case
    when started_at<=now()-interval '2 hours' then started_at+interval '2 hours'
    else now() end where id=s.id returning * into s;
  select coalesce(jsonb_agg(jsonb_build_object('video_id',p.video_id,'title',p.title,'thumb',p.thumb,'note',p.note,'added_by',p.added_by,'outcome',p.outcome)
    order by p.played_at,p.id),'[]'::jsonb) into v_plays from public.listen_plays p where p.session_id=s.id;
  v_summary:=jsonb_build_object('session_id',s.id,'started_at',coalesce(s.began_at,s.started_at),'ended_at',s.ended_at,'plays',v_plays);
  insert into private.listen_end_summaries(session_id,summary) values(s.id,v_summary);
  perform private.broadcast(v_couple,'listen_ended',v_summary);
  return v_summary;
end $$;

-- 2.8 R2-A-09: a refunded gift stops counting.
alter table public.pro_gifts add column revoked_at timestamptz;

create function public.svc_revoke_gift(p_user uuid, p_transaction_id text, p_purchased_at timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
declare g public.pro_gifts; v_couple uuid; v_n int;
begin
  perform pg_advisory_xact_lock(hashtextextended('gift:' || coalesce(p_transaction_id, ''), 0));
  select * into g from public.pro_gifts where transaction_id = p_transaction_id for update;
  if not found then
    -- the store's id can differ from the one saved: the one gift of this person bought at that moment
    select count(*) into v_n from public.pro_gifts x
     where x.from_user = p_user and x.transaction_id is not null
       and x.purchased_at between p_purchased_at - interval '2 seconds' and p_purchased_at + interval '2 seconds';
    if v_n <> 1 then return false; end if;
    select * into g from public.pro_gifts x
     where x.from_user = p_user and x.transaction_id is not null
       and x.purchased_at between p_purchased_at - interval '2 seconds' and p_purchased_at + interval '2 seconds'
     for update;
  end if;
  if g.from_user is distinct from p_user then return false; end if;
  if g.revoked_at is not null then return true; end if;
  update public.pro_gifts
     set revoked_at = now(),
         until = least(until, case when opens_at <= now() then greatest(opens_at, now()) else opens_at end)
   where id = g.id;
  v_couple := private.active_couple_of(coalesce(g.to_user, g.from_user));
  if v_couple is not null then perform private.recompute_couple_premium(v_couple); end if;
  return true;
end $$;
revoke all on function public.svc_revoke_gift(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.svc_revoke_gift(uuid, text, timestamptz) to service_role;

-- R2-C-06: the gift belongs to whoever received it, also in a new couple.
create or replace function private.process_pro_gifts()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in
    select c.id from public.couples c
     where c.status = 'active' and not c.is_premium
       and exists (select 1 from public.pro_gifts g
                   join public.couple_members m on m.user_id = coalesce(g.to_user, g.from_user) and m.couple_id = c.id and m.left_at is null
                   where g.transaction_id is not null and g.opens_at <= now() and g.until > now())
    union
    select c.id from public.couples c
     where c.is_premium and c.subscription_expires_at is not null and c.subscription_expires_at <= now()
    union
    -- gift ended early (refund/revoke) or its window moved: source says gift but no live gift backs it
    select c.id from public.couples c
     where c.is_premium and c.pro_source = 'gift'
       and not exists (select 1 from public.pro_gifts g
                   join public.couple_members m on m.user_id = coalesce(g.to_user, g.from_user) and m.couple_id = c.id and m.left_at is null
                   where g.transaction_id is not null and g.opens_at <= now() and g.until > now())
  loop
    perform private.recompute_couple_premium(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- 2.8: a revoked gift is not shown as scheduled, and one revoked before it opened never counts as lapsed Pro.
create or replace function public.get_pro_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; c public.couples; v_pro boolean := false; v_src text := 'none';
  v_payer uuid; v_period text; v_renews timestamptz; v_expires timestamptz; v_trial timestamptz;
  v_gift jsonb; v_voice boolean := false; v_touches int := 0; v_celebrate boolean := false; e public.user_entitlements;
  v_grace boolean := false; v_grace_until timestamptz; v_store text; v_pe public.user_entitlements; v_last timestamptz;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is not null then
    select * into c from public.couples where id = v_couple;
    v_pro := private.is_couple_premium(v_couple);
    if v_pro then
      v_src := coalesce(c.pro_source, case when c.subscription_expires_at is null then 'lifetime' else 'subscription' end);
      v_payer := c.subscribed_by_user_id;
      if v_src = 'subscription' then
        v_period := coalesce(c.pro_period_type, 'normal');
        v_trial := case when v_period = 'trial' then c.pro_trial_ends_at end;
        if c.pro_will_renew then v_renews := c.subscription_expires_at; else v_expires := c.subscription_expires_at; end if;
      elsif v_src = 'gift' then
        v_expires := c.subscription_expires_at;
      end if;
    end if;
    select coalesce(m.first_voice_used, false), coalesce(m.celebrate_pro, false) into v_voice, v_celebrate
      from public.couple_members m where m.couple_id = v_couple and m.user_id = uid and m.left_at is null;
    v_touches := (select count(*) from public.touch_patterns t where t.couple_id = v_couple);
    -- an opened gift is visible to both partners; a scheduled one only to its buyer (keeps the surprise)
    -- a scheduled gift stays a full surprise: only its buyer sees it before it opens
    select jsonb_build_object('from_id', g.from_user,
             'from_name', (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = g.from_user),
             'note', g.note,
             'opens_at', g.opens_at, 'until', g.until, 'opened', g.opens_at <= now()) into v_gift
      from public.pro_gifts g
      join public.couple_members m on m.user_id = coalesce(g.to_user, g.from_user) and m.couple_id = v_couple and m.left_at is null
     where g.transaction_id is not null and g.until > now() and g.revoked_at is null
       and (g.opens_at <= now() or g.from_user = uid)
     order by g.opens_at desc limit 1;
  else
    -- not paired: the payer keeps what they bought (their own entitlement or gift)
    select * into e from public.user_entitlements ue
     where ue.user_id = uid and ue.is_active and (ue.expires_at is null or ue.expires_at > now());
    if found then
      v_pro := true; v_payer := uid; v_src := e.source;
      if e.source = 'subscription' then
        v_period := case when lower(e.period_type) = 'trial' then 'trial' else 'normal' end;
        v_trial := case when v_period = 'trial' then coalesce(e.trial_ends_at, e.expires_at) end;
        if e.will_renew then v_renews := e.expires_at; else v_expires := e.expires_at; end if;
      end if;
    else
      select g.until into v_expires from public.pro_gifts g
       where coalesce(g.to_user, g.from_user) = uid and g.transaction_id is not null and g.opens_at <= now() and g.until > now()
       order by g.until desc limit 1;
      if found then v_pro := true; v_payer := uid; v_src := 'gift'; end if;
    end if;
  end if;
  -- billing state of the payer's own subscription (the partner never sees grace or the store)
  if v_pro and v_src = 'subscription' and v_payer = uid then
    select * into v_pe from public.user_entitlements ue where ue.user_id = uid;
    if found then
      v_grace := coalesce(v_pe.in_grace_period, false);
      v_grace_until := case when v_grace then v_pe.expires_at end;
      v_store := v_pe.store;
    end if;
  end if;
  -- lapsed Pro: when this couple/user has no active Pro, report the most recent past expiry (QA-F-iOS02)
  if not v_pro then
    select max(x) into v_last from (
      select c.subscription_expires_at as x where v_couple is not null and c.subscription_expires_at <= now()
      union all
      select ue.expires_at from public.user_entitlements ue
       where ue.expires_at <= now()
         and (ue.user_id = uid or ue.user_id in (select m.user_id from public.couple_members m where m.couple_id = v_couple and m.left_at is null))
      union all
      select g.until from public.pro_gifts g
       where coalesce(g.to_user, g.from_user) = uid and g.transaction_id is not null and g.opens_at <= now() and g.until <= now() and g.until > g.opens_at
    ) q;
  end if;
  return jsonb_build_object(
    'pro', v_pro,
    'last_expired_at', v_last,
    'in_grace', v_grace,
    'grace_until', v_grace_until,
    'will_renew', v_renews is not null,
    'store', v_store,
    'source', v_src,
    'payer_id', v_payer,
    'is_payer', v_payer is not null and v_payer = uid,
    'period_type', v_period,
    'renews_at', v_renews,
    'expires_at', v_expires,
    'trial_ends_at', v_trial,
    'gift', v_gift,
    'free', jsonb_build_object(
      'voice_first_used', v_voice,
      'custom_touches_used', v_touches,
      'custom_touches_limit', 2,
      'ritual_free_kinds', jsonb_build_array('tea'),
      'mission_swaps_pro_only', true),
    'celebrate_partner_unlock', v_pro and v_celebrate and v_payer is distinct from uid);
end $$;

-- 2.9 R2-A-10, R2-C-07: exports are limited, claimed by one worker, and finished only while pending.
alter table public.data_exports add column started_at timestamptz;

create or replace function public.request_data_export() returns public.data_exports
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_row public.data_exports;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('data_export:' || v_uid::text, 0));
  if exists (select 1 from public.data_exports where user_id = v_uid and status = 'pending')
     or exists (select 1 from public.data_exports where user_id = v_uid and status = 'ready' and requested_at > now() - interval '24 hours') then
    raise exception 'EXPORT_RATE_LIMITED' using errcode = 'P0001';
  end if;
  -- R2-A-10: cancelling does not give the request back
  if (select count(*) from public.data_exports where user_id = v_uid and requested_at > now() - interval '24 hours') >= 5 then
    raise exception 'EXPORT_RATE_LIMITED' using errcode = 'P0001';
  end if;
  insert into public.data_exports (user_id) values (v_uid) returning * into v_row;
  return v_row;
end $$;

create function public.svc_claim_data_export(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.data_exports set started_at = now()
   where id = p_id and status = 'pending' and (started_at is null or started_at < now() - interval '10 minutes');
  return found;
end $$;
revoke all on function public.svc_claim_data_export(uuid) from public, anon, authenticated;
grant execute on function public.svc_claim_data_export(uuid) to service_role;

create function public.svc_finish_data_export(p_id uuid, p_path text, p_ready timestamptz, p_expires timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.data_exports set status = 'ready', path = p_path, ready_at = p_ready, expires_at = p_expires
   where id = p_id and status = 'pending';
  return found;
end $$;
revoke all on function public.svc_finish_data_export(uuid, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.svc_finish_data_export(uuid, text, timestamptz, timestamptz) to service_role;

-- 2.10 R2-B-07: undos are remembered for a day.
create table private.fund_undos (
  user_id    uuid not null references auth.users (id) on delete cascade,
  couple_id  uuid not null references public.couples (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index fund_undos_user_idx on private.fund_undos (user_id, created_at);
alter table private.fund_undos enable row level security;
revoke all on private.fund_undos from public, anon, authenticated;

create or replace function public.fund_undo(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; e public.visit_fund_entries; v_hidden_by uuid;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  select x.* into e from public.visit_fund_entries x
    join public.visit_funds f on f.id = x.fund_id and f.closed_at is null
   where x.id = p_id and x.couple_id = v_couple and x.user_id = uid
     for update of f;
  if not found then perform private.err('NOT_FOUND'); end if;
  if e.created_at <= now() - interval '24 hours' then perform private.err('UNDO_EXPIRED'); end if;
  -- R2-B-07: while the other person hides the amounts, add and undo must not be a way to measure them
  delete from private.fund_undos where created_at < now() - interval '2 days';
  select percent_only_by into v_hidden_by from public.visit_funds where id = e.fund_id;
  if v_hidden_by <> uid
     and (select count(*) from private.fund_undos where user_id = uid and created_at > now() - interval '24 hours') >= 5 then
    perform private.err('RATE_LIMITED');
  end if;
  insert into private.fund_undos (user_id, couple_id) values (uid, v_couple);
  delete from public.visit_fund_entries where id = p_id;
  perform private.fund_recheck(e.fund_id, uid, v_partner);
  perform private.broadcast(v_couple, 'fund_updated', jsonb_build_object('fund_id', e.fund_id, 'entry_id', p_id));
  return private.fund_view(v_couple, uid);
end $$;

-- 2.11 R2-B-11: no weather for someone who turned it off.
create or replace function public.svc_upsert_weather(p_user_id uuid, p_condition text, p_temp_c numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old text; v_couple uuid; v_to uuid;
begin
  if p_condition not in ('clear','cloudy','rain','snow','storm','fog') then perform private.err('INVALID_CONDITION'); end if;
  -- R2-B-11: weather was turned off (or the city hidden) while this fetch was running
  if not exists (select 1 from public.profiles where id = p_user_id and weather_lat is not null) then return; end if;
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
