-- Storage watch (docs/CONTRACT-storage-watch-2026-12-27.md): the free plan holds 1 GB of files in total, and over it
-- Supabase may refuse the whole project. So: a warning email first, then sending videos pauses.

create table private.storage_watch (
  id               int primary key default 1 check (id = 1),
  warn_mb          int not null default 700,
  pause_mb         int not null default 900,
  resume_mb        int not null default 800,
  used_bytes       bigint not null default 0,
  checked_at       timestamptz,
  paused           boolean not null default false,
  alert            text check (alert in ('warning','paused')),   -- the alert that is wanted now
  emailed_alert    text,
  emailed_at       timestamptz,
  email_claimed_at timestamptz,
  check (warn_mb < pause_mb and resume_mb < pause_mb)
);
alter table private.storage_watch enable row level security;
revoke all on private.storage_watch from public, anon, authenticated, service_role;
insert into private.storage_watch default values;

create function private.check_storage()
returns void language plpgsql security definer set search_path = '' as $$
declare w private.storage_watch; v_used bigint; v_paused boolean; v_alert text;
begin
  select * into w from private.storage_watch where id = 1 for update;
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0) into v_used from storage.objects o;
  v_paused := v_used >= w.pause_mb * 1048576::bigint or (w.paused and v_used >= w.resume_mb * 1048576::bigint);
  v_alert := case when v_paused then 'paused' when v_used >= w.warn_mb * 1048576::bigint then 'warning' end;
  update private.storage_watch s
     set used_bytes = v_used, checked_at = now(), paused = v_paused, alert = v_alert,
         emailed_alert = case when v_alert is not null then s.emailed_alert end,
         emailed_at = case when v_alert is not null then s.emailed_at end
   where s.id = 1;
  -- A failed kick must not undo the pause; the report timer kicks again.
  begin
    perform private.kick_report_email();
  exception when others then
    raise warning 'storage email kick failed (%)', sqlstate;
  end;
end $$;

-- From 'paused' back down to 'warning' is not news for 7 days.
create function private.storage_alert_due()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.storage_watch s
                  where s.alert is not null
                    and (s.emailed_at is null or s.emailed_at < now() - interval '7 days'
                         or (s.emailed_alert is distinct from s.alert
                             and not (s.alert = 'warning' and s.emailed_alert = 'paused')))
                    and (s.email_claimed_at is null or s.email_claimed_at <= now() - interval '10 minutes'))
$$;

create or replace function private.kick_report_email()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.report_emails_due() or private.storage_alert_due() then
    perform private.call_edge_function('report-email');
  end if;
end $$;

create function public.svc_claim_storage_alert()
returns table (alert text, used_mb int, pause_mb int)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform pg_advisory_xact_lock(hashtextextended('storage-alert', 0));
  if not private.storage_alert_due() then return; end if;
  return query
    update private.storage_watch s set email_claimed_at = now() where s.id = 1
    returning s.alert, (s.used_bytes / 1048576)::int, s.pause_mb;
end $$;

-- Only after a successful send; a failed one leaves the claim to run out.
create function public.svc_finish_storage_alert(p_alert text)
returns void language sql security definer set search_path = '' as $$
  update private.storage_watch set emailed_alert = p_alert, emailed_at = now(), email_claimed_at = null where id = 1
$$;

-- ---------------------------------------------------------------- videos: no new ones while paused
create function private.video_sending(p_couple uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.video_on(p_couple) and not exists (select 1 from private.storage_watch s where s.paused)
$$;

drop policy videos_obj_insert on storage.objects;
create policy videos_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'videos'
         and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
         and (storage.foldername(name))[2] = (select auth.uid())::text
         and (select private.video_sending(private.get_my_couple_id())));

create or replace function public.get_video_state()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_pro boolean;
begin
  select o_couple into v_couple from private.require_pair(uid);
  v_pro := private.is_couple_premium(v_couple);
  return jsonb_build_object('enabled', private.video_on(v_couple),
    'paused', (select s.paused from private.storage_watch s where s.id = 1), 'premium', v_pro,
    'can_send', v_pro or private.videos_sent_today(uid, v_couple) = 0,
    'kept', (select count(*) from public.videos v where v.couple_id = v_couple and v.kept_at is not null and v.gone_at is null));
end $$;

create or replace function public.send_video(p_client_id uuid, p_path text, p_duration_ms int, p_note text, p_reply_to uuid, p_can_save boolean)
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

revoke all on function private.check_storage(), private.storage_alert_due() from public, anon, authenticated;
revoke all on function public.svc_claim_storage_alert(), public.svc_finish_storage_alert(text)
  from public, anon, authenticated;
grant execute on function public.svc_claim_storage_alert(), public.svc_finish_storage_alert(text) to service_role;
revoke all on function private.video_sending(uuid) from public, anon;
grant execute on function private.video_sending(uuid) to authenticated;

-- ---------------------------------------------------------------- timer (same name = replaced)
do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping schedules';
    return;
  end if;
  begin
    execute 'select cron.schedule($1,$2,$3)' using 'storage-watch','*/10 * * * *','select private.check_storage()';
  exception when others then
    raise exception 'storage-watch cron registration failed: %', sqlerrm;
  end;
end $$;
