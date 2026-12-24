-- Phase 3c: little videos. See docs/CONTRACT-video-3c-2026-12-24.md.
-- Clients get no table access: every read and write goes through the RPCs below. Files sit in the private 'videos' bucket.
-- Off for everyone (app_config.video_enabled) except couples listed in private.video_testers.

alter table public.app_config add column video_enabled boolean not null default false;
create table private.video_testers (couple_id uuid primary key references public.couples (id) on delete cascade);
revoke all on private.video_testers from public, anon, authenticated;

create table public.videos (
  id            uuid primary key,
  couple_id     uuid not null references public.couples (id) on delete cascade,
  sender_id     uuid not null references auth.users (id) on delete cascade,
  recipient_id  uuid not null references auth.users (id) on delete cascade,
  storage_path  text not null unique check (char_length(storage_path) <= 300),
  duration_ms   int not null check (duration_ms between 1000 and 61000),
  note          text check (char_length(note) <= 80),
  reply_to      uuid references public.videos (id) on delete set null,
  is_reply      boolean not null default false,
  can_save      boolean not null default true,
  created_at    timestamptz not null default now(),
  watched_at    timestamptz,
  hearted_at    timestamptz,
  answer        text check (char_length(answer) <= 80),
  kept_at       timestamptz,
  removed_at    timestamptz,   -- "Remove for me", recipient only
  gone_at       timestamptz    -- taken back or deleted by the sender
);
create index videos_couple_idx on public.videos (couple_id, created_at desc);
create index videos_sender_idx on public.videos (sender_id, created_at desc);
create index videos_recipient_idx on public.videos (recipient_id);
create index videos_reply_idx on public.videos (reply_to) where reply_to is not null;
alter table public.videos enable row level security;
revoke all on public.videos from public, anon, authenticated;
grant all on public.videos to service_role;
create trigger videos_touch_day after insert on public.videos for each row execute function private.trg_touch_day();

-- 30 days after it is watched, 90 when nobody did. Kept: no end.
create function private.video_ends_at(v public.videos)
returns timestamptz language sql immutable set search_path = '' as $$
  select case when v.kept_at is not null then null
              when v.watched_at is not null then v.watched_at + interval '30 days'
              else v.created_at + interval '90 days' end
$$;
create function private.video_live(v public.videos)
returns boolean language sql stable set search_path = '' as $$
  select v.gone_at is null and coalesce(private.video_ends_at(v) > now(), true)
$$;
create function private.video_on(p_couple uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select c.video_enabled from public.app_config c where c.id = 1), false)
      or exists (select 1 from private.video_testers t where t.couple_id = p_couple)
$$;

-- ---------------------------------------------------------------- storage: {couple_id}/{sender_id}/{uuid}.mp4|mov
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('videos', 'videos', false, 52428800, array['video/mp4','video/quicktime']) on conflict (id) do nothing;

create function private.video_readable(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (storage.foldername(p_name))[2] = (select auth.uid())::text
      or exists (select 1 from public.videos v
                  where v.storage_path = p_name and v.recipient_id = (select auth.uid())
                    and v.couple_id = private.active_couple_of((select auth.uid()))
                    and v.removed_at is null and private.video_live(v)
                    and not private.reported_by_me('video', v.id))
$$;
create policy videos_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'videos' and (select private.video_readable(name)));
create policy videos_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'videos'
         and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
         and (storage.foldername(name))[2] = (select auth.uid())::text
         and (select private.video_on(private.get_my_couple_id())));
create policy videos_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[2] = (select auth.uid())::text);

-- ---------------------------------------------------------------- notifications
alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('vibe','vibe_urgent','prompt_answered','date_match','memory_added','digest',
    'entitlement_refresh','visit_live_activity','tap','heartbeat','tuck_in','letter_sent','letter_opened','weather_updated',
    'hug','touch','game_round','voice','call_proposal','doodle','ritual','trial_reminder',
    'song','focus','draw','game','listen_invite','listen_jam','listen_date','visit_planned','fund_milestone',
    'date_planned','date_reminder','date_started','video'));

create or replace function private.notify_category(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'tap' then 'hearts' when 'heartbeat' then 'hearts' when 'hug' then 'hearts' when 'touch' then 'hearts'
    when 'tuck_in' then 'hearts' when 'letter_sent' then 'hearts' when 'letter_opened' then 'hearts'
    when 'prompt_answered' then 'prompt'
    when 'voice' then 'voice' when 'video' then 'voice'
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

-- ---------------------------------------------------------------- RPCs
create function private.videos_sent_today(p_user uuid, p_couple uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.videos v join public.profiles p on p.id = v.sender_id
   where v.sender_id = p_user and v.couple_id = p_couple and not v.is_reply and v.gone_at is null
     and (v.created_at at time zone p.timezone)::date = (now() at time zone p.timezone)::date
$$;

create function public.get_video_state()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_pro boolean;
begin
  select o_couple into v_couple from private.require_pair(uid);
  v_pro := private.is_couple_premium(v_couple);
  return jsonb_build_object('enabled', private.video_on(v_couple), 'premium', v_pro,
    'can_send', v_pro or private.videos_sent_today(uid, v_couple) = 0,
    'kept', (select count(*) from public.videos v where v.couple_id = v_couple and v.kept_at is not null and v.gone_at is null));
end $$;

create function public.send_video(p_client_id uuid, p_path text, p_duration_ms int, p_note text, p_reply_to uuid, p_can_save boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_name text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_client_id is null then perform private.err('INVALID_ARGS'); end if;
  perform pg_advisory_xact_lock(hashtextextended('video:' || uid::text, 0));
  if exists (select 1 from public.videos where id = p_client_id) then
    if exists (select 1 from public.videos where id = p_client_id and sender_id = uid) then return p_client_id; end if;
    perform private.err('ID_CONFLICT');
  end if;
  if not private.video_on(v_couple) then perform private.err('VIDEO_OFF'); end if;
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
  if p_reply_to is null and not private.is_couple_premium(v_couple) and private.videos_sent_today(uid, v_couple) > 0 then
    perform private.err('VIDEO_LIMIT');
  end if;
  insert into public.videos (id, couple_id, sender_id, recipient_id, storage_path, duration_ms, note, reply_to, is_reply, can_save)
  values (p_client_id, v_couple, uid, v_to, p_path, p_duration_ms, v_note, p_reply_to, p_reply_to is not null, coalesce(p_can_save, true));
  v_name := private.display_name_of(uid);
  insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key)
  values (v_to, 'video', v_name, v_name || ' sent you a video',
          jsonb_build_object('couple_id', v_couple, 'sender_id', uid, 'video_id', p_client_id), false, 'video');
  perform private.broadcast(v_couple, 'video', jsonb_build_object('id', p_client_id, 'sender_id', uid));
  return p_client_id;
end $$;

-- The sender learns that it was watched, never when: their end date is rounded to the day.
create function public.get_videos()
returns table (id uuid, sender_id uuid, storage_path text, duration_ms int, note text, reply_to uuid, can_save boolean,
               created_at timestamptz, watched boolean, hearted boolean, answer text, kept boolean, ends_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid;
begin
  select o_couple into v_couple from private.require_pair(uid);
  return query
    select v.id, v.sender_id, v.storage_path, v.duration_ms, v.note, v.reply_to, v.can_save, v.created_at,
           v.watched_at is not null, v.hearted_at is not null, v.answer, v.kept_at is not null,
           case when v.sender_id = uid then date_trunc('day', private.video_ends_at(v)) else private.video_ends_at(v) end
      from public.videos v
     where v.couple_id = v_couple and private.video_live(v)
       and (v.sender_id = uid or (v.removed_at is null and not private.reported_by_me('video', v.id)))
     order by v.created_at desc, v.id desc limit 300;
end $$;

create function private.my_video(p_id uuid, p_uid uuid, p_as text)
returns public.videos language plpgsql security definer set search_path = '' as $$
declare v public.videos; v_couple uuid;
begin
  select o_couple into v_couple from private.require_pair(p_uid);
  select * into v from public.videos x where x.id = p_id and x.couple_id = v_couple for update;
  if not found or not private.video_live(v)
     or (p_as = 'sender' and v.sender_id <> p_uid)
     or (p_as = 'recipient' and v.recipient_id <> p_uid)
     or (v.recipient_id = p_uid and (v.removed_at is not null or private.reported_by_me('video', v.id))) then
    perform private.err('VIDEO_NOT_FOUND');
  end if;
  return v;
end $$;

create function public.mark_video_watched(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v public.videos;
begin
  v := private.my_video(p_id, uid, 'recipient');
  if v.watched_at is not null then return; end if;
  update public.videos set watched_at = now() where id = p_id;
  perform private.broadcast(v.couple_id, 'video', jsonb_build_object('id', p_id));
end $$;

create function public.answer_video(p_id uuid, p_heart boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v public.videos; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  v := private.my_video(p_id, uid, 'recipient');
  if char_length(coalesce(v_note, '')) > 80 then perform private.err('INVALID_CAPTION'); end if;
  update public.videos set hearted_at = case when p_heart is null then hearted_at when p_heart then coalesce(hearted_at, now()) end,
                           answer = coalesce(v_note, answer) where id = p_id;
  perform private.broadcast(v.couple_id, 'video', jsonb_build_object('id', p_id));
end $$;

create function public.keep_video(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v public.videos; v_couple uuid;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('video_keep:' || v_couple::text, 0));
  v := private.my_video(p_id, uid, 'any');
  if v.kept_at is not null then return; end if;
  if not private.is_couple_premium(v_couple)
     and (select count(*) from public.videos x where x.couple_id = v_couple and x.kept_at is not null and x.gone_at is null) >= 3 then
    perform private.err('KEEP_LIMIT');
  end if;
  update public.videos set kept_at = now() where id = p_id;
  perform private.broadcast(v_couple, 'video', jsonb_build_object('id', p_id));
end $$;

-- Sender only. p_unwatched_only = "Take it back": refused once it has been watched.
create function public.delete_video(p_id uuid, p_unwatched_only boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v public.videos;
begin
  v := private.my_video(p_id, uid, 'sender');
  if p_unwatched_only and v.watched_at is not null then perform private.err('VIDEO_WATCHED'); end if;
  update public.videos set gone_at = now() where id = p_id;
  update public.notification_outbox set sent_at = now()
   where kind = 'video' and sent_at is null and payload ->> 'video_id' = p_id::text;
  perform private.broadcast(v.couple_id, 'video', jsonb_build_object('id', p_id));
end $$;

create function public.remove_video_for_me(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  perform private.my_video(p_id, uid, 'recipient');
  update public.videos set removed_at = now() where id = p_id;
end $$;

-- ---------------------------------------------------------------- reports
alter table private.reports drop constraint reports_kind_check;
alter table private.reports add constraint reports_kind_check check (kind in ('person','letter','voice','doodle','memory','video'));

create or replace function public.report(p_id uuid, p_kind text, p_item_id uuid, p_couple_id uuid, p_reason text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_from uuid; v_snap jsonb; v_bucket text; v_path text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_id is null or p_kind is null or p_kind not in ('person','letter','voice','doodle','memory','video')
     or (p_kind = 'person') <> (p_item_id is null)
     or (p_reason is not null and p_reason not in ('hurtful','intimate','minor','other'))
     or char_length(coalesce(v_note, '')) > 1000 then perform private.err('INVALID_ARGS'); end if;
  perform pg_advisory_xact_lock(hashtextextended('report:' || uid::text, 0));
  if exists (select 1 from private.reports r where r.id = p_id) then
    if exists (select 1 from private.reports r where r.id = p_id and r.reporter_id = uid) then return; end if;
    perform private.err('ID_CONFLICT');
  end if;
  if (select count(*) from private.reports r where r.reporter_id = uid and r.created_at > now() - interval '24 hours') >= 20 then
    perform private.err('RATE_LIMITED');
  end if;

  if p_kind = 'person' then
    select m.couple_id, o.user_id into v_couple, v_from
      from public.couple_members m join public.couple_members o on o.couple_id = m.couple_id and o.user_id <> uid
     where m.couple_id = p_couple_id and m.user_id = uid;
  elsif p_kind = 'memory' then
    select x.couple_id, x.user_id, to_jsonb(x), 'memories', x.storage_path into v_couple, v_from, v_snap, v_bucket, v_path
      from public.memories x where x.id = p_item_id;
  elsif p_kind = 'doodle' then
    select x.couple_id, x.sender_id, to_jsonb(x), 'doodles', x.photo_path into v_couple, v_from, v_snap, v_bucket, v_path
      from public.doodles x where x.id = p_item_id and x.recipient_id = uid;
  elsif p_kind = 'video' then
    select x.couple_id, x.sender_id, to_jsonb(x), 'videos', x.storage_path into v_couple, v_from, v_snap, v_bucket, v_path
      from public.videos x where x.id = p_item_id and x.recipient_id = uid and x.gone_at is null;
  elsif p_kind = 'voice' then
    select x.couple_id, x.sender_id, to_jsonb(x), 'voices', x.storage_path into v_couple, v_from, v_snap, v_bucket, v_path
      from public.morning_voices x where x.id = p_item_id and x.recipient_id = uid and x.deliver_after <= now() and x.superseded_at is null;
  else
    -- Only an opened letter: a report must not be a way to learn about a sealed one.
    select x.couple_id, x.author_id, to_jsonb(x) || jsonb_build_object('body', b.body, 'media_path', b.media_path)
      into v_couple, v_from, v_snap
      from public.letters x left join public.letter_bodies b on b.letter_id = x.id
     where x.id = p_item_id and x.recipient_id = uid and x.opened_at is not null;
  end if;
  if v_couple is null or v_from is null or v_from = uid
     or not exists (select 1 from public.couple_members m where m.couple_id = v_couple and m.user_id = uid) then
    perform private.err('REPORT_NOT_FOUND');
  end if;
  insert into private.reports (id, reporter_id, reported_id, couple_id, kind, item_id, reason, note, snapshot, bucket, object_path)
  values (p_id, uid, v_from, v_couple, p_kind, p_item_id, p_reason, v_note, v_snap,
          case when v_path is not null then v_bucket end, v_path);
end $$;

-- ---------------------------------------------------------------- clean-up (purge-archived runs it nightly) and account deletion
-- Ended, taken back, or uploaded but never sent for a day. Files of an open report stay.
create function public.svc_dead_videos(p_limit int default 500)
returns setof text language plpgsql security definer set search_path = '' as $$
begin
  return query select o.name from storage.objects o
   where o.bucket_id = 'videos' and o.created_at < now() - interval '1 day'
     and not exists (select 1 from public.videos v where v.storage_path = o.name and private.video_live(v))
     and not private.is_reported_object('videos', o.name)
   order by o.created_at limit least(greatest(p_limit, 1), 1000);
end $$;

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
         or (o.bucket_id in ('voices', 'doodles', 'videos') and (storage.foldername(o.name))[2] = p_user_id::text)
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
  delete from public.videos where sender_id = p_user_id;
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

do $$
declare f text;
begin
  foreach f in array array['private.video_ends_at(public.videos)','private.video_live(public.videos)','private.video_on(uuid)',
    'private.videos_sent_today(uuid,uuid)','private.my_video(uuid,uuid,text)','public.svc_dead_videos(int)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.get_video_state()','public.send_video(uuid,text,int,text,uuid,boolean)','public.get_videos()',
    'public.mark_video_watched(uuid)','public.answer_video(uuid,boolean,text)','public.keep_video(uuid)',
    'public.delete_video(uuid,boolean)','public.remove_video_for_me(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke all on function private.video_readable(text) from public, anon;
grant execute on function private.video_readable(text), private.video_on(uuid) to authenticated;
grant execute on function public.svc_dead_videos(int) to service_role;
revoke all on function public.svc_delete_user_content(uuid) from public, anon, authenticated;
grant execute on function public.svc_delete_user_content(uuid) to service_role;
