-- Security fixes, part 1: files (docs/CONTRACT-security-fixes-2026-12-27.md).

-- ---------------------------------------------------------------- where a file is in use
-- Every column or json key that can hold a path in memories, doodles, voices or videos. A new one MUST be added here:
-- svc_dead_files deletes what is not listed.
create view private.used_paths as
  select storage_path as name from public.memories where storage_path is not null
  union all select photo_path from public.doodles where photo_path is not null
  union all select storage_path from public.morning_voices
  union all select storage_path from public.videos
  union all select media_path from public.letter_bodies where media_path is not null
  union all select result ->> 'photo_path' from public.games where result ->> 'photo_path' is not null
  union all select payload ->> 'path' from public.game_moves where payload ->> 'path' is not null;
revoke all on private.used_paths from public, anon, authenticated;

-- ---------------------------------------------------------------- upload room
create table private.upload_limits (
  bucket    text not null,
  premium   boolean not null,
  day_files int not null,
  day_mb    int not null,
  primary key (bucket, premium)
);
alter table private.upload_limits enable row level security;
revoke all on private.upload_limits from public, anon, authenticated;
insert into private.upload_limits (bucket, premium, day_files, day_mb) values
  ('videos', false, 10, 150), ('videos', true, 50, 600),
  ('memories', false, 50, 150), ('memories', true, 80, 300),
  ('doodles', false, 60, 60), ('doodles', true, 60, 60),
  ('voices', false, 30, 30), ('voices', true, 30, 30);

-- The caller has an active space and uploaded less than both limits in the last 24 hours.
create function private.upload_room(p_bucket text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from (select private.active_couple_of((select auth.uid())) as couple_id) me
      join private.upload_limits l on l.bucket = p_bucket and l.premium = private.is_couple_premium(me.couple_id)
     cross join lateral (
       select count(*) as files, coalesce(sum((o.metadata ->> 'size')::bigint), 0) as bytes
         from storage.objects o
        where o.bucket_id = p_bucket and split_part(o.name, '/', 2) = (select auth.uid())::text
          and o.created_at > now() - interval '24 hours') u
     where me.couple_id is not null and u.files < l.day_files and u.bytes < l.day_mb * 1048576::bigint)
$$;

create function private.unused_uploads(p_bucket text)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from storage.objects o
   where o.bucket_id = p_bucket and split_part(o.name, '/', 2) = (select auth.uid())::text
     and not exists (select 1 from private.used_paths u where u.name = o.name)
$$;
revoke all on function private.upload_room(text), private.unused_uploads(text) from public, anon;
grant execute on function private.upload_room(text), private.unused_uploads(text) to authenticated;

drop policy videos_obj_insert on storage.objects;
create policy videos_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'videos'
         and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
         and (storage.foldername(name))[2] = (select auth.uid())::text
         and (select private.video_sending(private.get_my_couple_id()))
         and (select private.upload_room('videos'))
         and private.unused_uploads('videos') < 5);

drop policy memories_obj_insert on storage.objects;
create policy memories_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'memories'
         and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
         and (storage.foldername(name))[2] = (select auth.uid())::text
         and (select private.is_couple_premium(private.get_my_couple_id()))
         and (select private.upload_room('memories')));

drop policy memories_obj_insert_free on storage.objects;
create policy memories_obj_insert_free on storage.objects for insert to authenticated
  with check (bucket_id = 'memories'
         and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
         and (storage.foldername(name))[2] = (select auth.uid())::text
         and array_length(storage.foldername(name), 1) = 2
         and lower(name) ~ '\.(jpg|jpeg|png|webp|heic)$'
         and private.free_photo_allowed((select private.get_my_couple_id()))
         and (select private.upload_room('memories')));

drop policy memories_obj_insert_date on storage.objects;
create policy memories_obj_insert_date on storage.objects for insert to authenticated
  with check (bucket_id = 'memories'
         and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
         and (storage.foldername(name))[2] = (select auth.uid())::text
         and array_length(storage.foldername(name), 1) = 2
         and lower(name) ~ '\.(jpg|jpeg|png|webp|heic)$'
         and private.date_photo_allowed((select private.get_my_couple_id()))
         and (select private.upload_room('memories'))
         and private.unused_uploads('memories') < 6);

drop policy doodles_obj_insert on storage.objects;
create policy doodles_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'doodles'
    and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and (select private.storage_uploads_today('doodles')) < 60
    and (select private.upload_room('doodles')));

drop policy voices_obj_insert on storage.objects;
create policy voices_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'voices'
    and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and (select private.storage_uploads_today('voices')) < 30
    and (select private.may_upload_voice())
    and (select private.upload_room('voices')));

create or replace function private.check_storage()
returns void language plpgsql security definer set search_path = '' as $$
declare w private.storage_watch; v_used bigint; v_paused boolean; v_alert text;
begin
  select * into w from private.storage_watch where id = 1 for update;
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0) into v_used from storage.objects o;
  v_paused := v_used >= w.pause_mb * 1048576::bigint or (w.paused and v_used >= w.resume_mb * 1048576::bigint);
  v_alert := case when v_paused then 'paused' when v_used >= w.warn_mb * 1048576::bigint then 'warning' end;
  update private.storage_watch s
     set used_bytes = v_used, checked_at = now(), paused = v_paused, alert = v_alert,
         -- Kept for a day after the alert goes away, so filling and emptying is not an email each time.
         emailed_alert = case when v_alert is not null or s.emailed_at > now() - interval '1 day' then s.emailed_alert end,
         emailed_at = case when v_alert is not null or s.emailed_at > now() - interval '1 day' then s.emailed_at end
   where s.id = 1;
  -- A failed kick must not undo the pause; the report timer kicks again.
  begin
    perform private.kick_report_email();
  exception when others then
    raise warning 'storage email kick failed (%)', sqlstate;
  end;
end $$;

-- ---------------------------------------------------------------- memories are written through the server only
revoke insert, update on public.memories from authenticated;
drop policy memories_insert on public.memories;
drop policy memories_update on public.memories;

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
    -- At the free limit a date can still be saved with a photo, but not without end.
    if private.photos_used(v_couple) >= private.photo_limit(v_couple)
       and (select count(*) from public.date_sessions d join public.memories m on m.id = d.memory_id
             where d.couple_id = v_couple and m.storage_path is not null and d.saved_at > now() - interval '24 hours') >= 3 then
      perform private.require_pro(v_couple, 'memories');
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

-- ---------------------------------------------------------------- proof of a report
insert into storage.buckets (id, name, public) values ('evidence', 'evidence', false) on conflict (id) do nothing;

alter table private.reports
  add column evidence_path text,
  add column evidence_at timestamptz,
  add column evidence_tries int not null default 0;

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
    select x.couple_id, x.author_id, to_jsonb(x) || jsonb_build_object('body', b.body, 'media_path', b.media_path),
           'memories', b.media_path
      into v_couple, v_from, v_snap, v_bucket, v_path
      from public.letters x left join public.letter_bodies b on b.letter_id = x.id
     where x.id = p_item_id and x.recipient_id = uid and x.opened_at is not null;
  end if;
  if v_couple is null or v_from is null or v_from = uid
     or not exists (select 1 from public.couple_members m where m.couple_id = v_couple and m.user_id = uid) then
    perform private.err('REPORT_NOT_FOUND');
  end if;
  -- The service role copies this file, so only a path in the reported person's own folder is kept.
  if position(v_couple::text || '/' || v_from::text || '/' in v_path) is distinct from 1 or position('..' in v_path) > 0 then
    v_path := null;
  end if;
  insert into private.reports (id, reporter_id, reported_id, couple_id, kind, item_id, reason, note, snapshot, bucket, object_path)
  values (p_id, uid, v_from, v_couple, p_kind, p_item_id, p_reason, v_note, v_snap,
          case when v_path is not null then v_bucket end, v_path);
end $$;

-- A reported file cannot be deleted only while its copy is still to be made, and for an hour at most.
create or replace function private.is_reported_object(p_bucket text, p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.reports r
                  where r.bucket = p_bucket and r.object_path = p_name and r.handled_at is null
                    and r.evidence_at is null and r.created_at > now() - interval '1 hour')
$$;

create function public.svc_claim_evidence(p_limit int default 20)
returns table (id uuid, bucket text, object_path text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  return query
    with picked as (
      select r.id from private.reports r
       where r.handled_at is null and r.evidence_at is null and r.object_path is not null and r.evidence_tries < 10
       order by r.created_at
       limit least(greatest(p_limit, 1), 100)
       for update skip locked
    )
    update private.reports r set evidence_tries = r.evidence_tries + 1
      from picked p where r.id = p.id
    returning r.id, r.bucket, r.object_path;
end $$;

create function public.svc_finish_evidence(p_id uuid, p_path text)
returns void language sql security definer set search_path = '' as $$
  update private.reports set evidence_path = p_path, evidence_at = now() where id = p_id
$$;

-- Also when evidence is waiting. The insert trigger calls this, so a new report with a file is copied at once.
create or replace function private.kick_report_email()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.report_emails_due() or private.storage_alert_due()
     or exists (select 1 from private.reports r where r.handled_at is null and r.evidence_at is null
                   and r.object_path is not null and r.evidence_tries < 10) then
    perform private.call_edge_function('report-email');
  end if;
end $$;

-- ---------------------------------------------------------------- reported items still count as history
create or replace function public.start_game(p_client_id uuid, p_kind text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_tz text; v_anchor_tz text; v_month date; v_current_month date; v_game public.games;
  v_choices jsonb; v_secret jsonb; v_state jsonb; v_result jsonb; v_name text;
  v_counts jsonb; v_items jsonb; v_questions jsonb := '[]'::jsonb; v_answers jsonb := '[]'::jsonb;
  v_item jsonb; v_opts jsonb; v_ans int; v_prompt text; v_i int := 0; v_total int;
  v_secret_text text; v_mode text; v_prompt_id text; v_prompt_text text; v_hours int; v_deadline timestamptz; v_expired record; v_initial_line text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_client_id is null then perform private.err('INVALID_ARGS'); end if;
  if p_kind is null or p_kind not in ('draw_guess','remember','twenty','hunt','story') then perform private.err('INVALID_KIND'); end if;
  if p_args is not null and (jsonb_typeof(p_args)<>'object' or octet_length(p_args::text)>1024) then perform private.err('INVALID_ARGS'); end if;
  perform pg_advisory_xact_lock(hashtextextended('game-start:' || uid::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('game-open:' || v_couple::text || ':' || p_kind, 0));
  select * into v_game from public.games where id = p_client_id;
  if found then
    if v_game.created_by <> uid or v_game.couple_id <> v_couple then perform private.err('ID_CONFLICT'); end if;
    if v_game.kind <> p_kind then perform private.err('ID_CONFLICT'); end if;
    if p_kind = 'draw_guess' then
      select data -> 'choices' into v_choices from private.game_secrets where game_id = p_client_id;
      return jsonb_build_object('id',p_client_id,'kind',p_kind,'choices',coalesce(v_choices,'[]'::jsonb));
    end if;
    if p_kind='remember' then return jsonb_build_object('id',p_client_id,'kind',p_kind,'questions',v_game.state->'questions'); end if;
    return jsonb_build_object('id',p_client_id,'kind',p_kind);
  end if;
  if p_kind='hunt' then
    for v_expired in update public.games set status='done',finished_at=now(),result=jsonb_build_object('expired',true)
      where couple_id=v_couple and kind='hunt' and status='open' and (state->>'deadline')::timestamptz<now()
      returning id
    loop
      perform private.broadcast(v_couple,'game_done',jsonb_build_object('game_id',v_expired.id,'status','done','result',jsonb_build_object('expired',true)));
    end loop;
  end if;
  if exists (select 1 from public.games where couple_id = v_couple and kind = p_kind and status = 'open') then
    perform private.err('GAME_OPEN');
  end if;
  select timezone into v_tz from public.profiles where id = uid;
  if (select count(*) from public.games where created_by = uid
      and (created_at at time zone coalesce(v_tz,'UTC'))::date = (now() at time zone coalesce(v_tz,'UTC'))::date) >= 20 then
    perform private.err('RATE_LIMITED');
  end if;
  if p_kind = 'draw_guess' then
    select jsonb_agg(jsonb_build_object('level', level, 'word', word) order by level)
      into v_choices from (
        select distinct on (level) level, word from public.game_words
         where lang = 'en' and level in ('easy','medium','hard') order by level, random()
      ) w;
    if jsonb_array_length(coalesce(v_choices,'[]'::jsonb)) <> 3 then perform private.err('GAME_DATA_UNAVAILABLE'); end if;
    v_state := jsonb_build_object('phase','pick','drawer',uid,'misses',0,'hint','');
    v_secret := jsonb_build_object('choices',v_choices);
    insert into public.games (id,couple_id,kind,turn_user,state,created_by)
      values (p_client_id,v_couple,p_kind,uid,v_state,uid);
    insert into private.game_secrets (game_id,data) values (p_client_id,v_secret);
    v_result := jsonb_build_object('id',p_client_id,'kind',p_kind,'choices',v_choices);
  elsif p_kind='remember' then
    perform private.require_pro(v_couple,'game_remember');
    select anchor_timezone into v_anchor_tz from public.couples where id=v_couple;
    select jsonb_build_object(
      'songs',(select count(*) from public.songs where couple_id=v_couple and nullif(btrim(title),'') is not null),
      'memories',(select count(*) from public.memories where couple_id=v_couple and nullif(btrim(caption),'') is not null),
      'letters',(select count(*) from public.letters where couple_id=v_couple and nullif(btrim(title),'') is not null),
      'doodles',(select count(*) from public.doodles where couple_id=v_couple and nullif(btrim(caption),'') is not null)
    ) into v_counts;
    v_current_month:=date_trunc('month',now() at time zone v_anchor_tz)::date;
    select jsonb_agg(jsonb_build_object('category',category,'label',label,'month_start',month_start) order by random()),count(*)
      into v_items,v_total
      from (
        select category,label,min(month_start) month_start
          from (
            select 'song'::text category,btrim(title) label,date_trunc('month',created_at at time zone v_anchor_tz)::date month_start
              from public.songs where couple_id=v_couple and nullif(btrim(title),'') is not null
            union all
            select 'memory',btrim(caption),date_trunc('month',coalesce(milestone_date::timestamp,created_at at time zone v_anchor_tz))::date
              from public.memories where couple_id=v_couple and nullif(btrim(caption),'') is not null and not private.is_reported('memory',id)
            union all
            select 'letter',btrim(title),date_trunc('month',created_at at time zone v_anchor_tz)::date
              from public.letters where couple_id=v_couple and nullif(btrim(title),'') is not null and not private.is_reported('letter',id)
            union all
            select 'doodle',btrim(caption),date_trunc('month',created_at at time zone v_anchor_tz)::date
              from public.doodles where couple_id=v_couple and nullif(btrim(caption),'') is not null and not private.is_reported('doodle',id)
          ) history_items
         group by category,label
        having count(distinct month_start)=1
      ) single_month_items
     where month_start<=v_current_month;
    if v_total < 5 then
      raise exception using errcode='P0001', message='NOT_ENOUGH_HISTORY', detail=v_counts::text;
    end if;
    for v_item in select value from jsonb_array_elements(v_items) limit 5 loop
      v_month:=(v_item->>'month_start')::date;
      v_prompt := case v_item->>'category'
        when 'song' then 'When did we share this song?'
        when 'memory' then 'When did we save this memory?'
        when 'letter' then 'When did we write this letter?'
        else 'When did we make this doodle?' end;
      with distinct_months as (
        select distinct (item->>'month_start')::date month_start
          from jsonb_array_elements(v_items) as items(item)
         where (item->>'month_start')::date<>v_month
      ), other_months as (
        select month_start from distinct_months
         order by abs(month_start-v_month),random()
         limit 3
      ), fallback_months as (
        select month_start from (
          select (v_month+make_interval(months=>n::int))::date month_start
            from generate_series(-3,3) n
           where n<>0
             and (v_month+make_interval(months=>n::int))::date<=v_current_month
             and not exists (select 1 from other_months o where o.month_start=(v_month+make_interval(months=>n::int))::date)
        ) candidates
         order by random()
         limit greatest(0,3-(select count(*) from other_months))
      ), choices as (
        select v_month month_start,true correct
        union all select month_start,false from other_months
        union all select month_start,false from fallback_months
      ), ranked as (
        select month_start,correct,row_number() over (order by random())-1 idx from choices
      )
      select jsonb_agg(to_char(month_start,'Mon YYYY') order by idx),max(idx) filter (where correct)
        into v_opts,v_ans from ranked;
      v_questions := v_questions || jsonb_build_array(jsonb_build_object('i',v_i,'prompt',v_prompt,
        'item',jsonb_build_object('category',v_item->>'category','label',v_item->>'label'),'options',v_opts));
      v_answers := v_answers || to_jsonb(v_ans);
      v_i := v_i + 1;
    end loop;
    v_state := jsonb_build_object('questions',v_questions,'answered','[]'::jsonb);
    insert into public.games (id,couple_id,kind,turn_user,state,created_by)
      values (p_client_id,v_couple,p_kind,null,v_state,uid);
    insert into private.game_secrets (game_id,data) values (p_client_id,jsonb_build_object('answers',v_answers));
    v_name := coalesce(nullif(private.display_name_of(uid),''),'They');
    perform private.notify_user(v_to,'game',v_name,v_name || ' started a Remember us? game',
      jsonb_build_object('couple_id',v_couple,'game_id',p_client_id,'kind',p_kind),'game:' || p_client_id::text);
    v_result := jsonb_build_object('id',p_client_id,'kind',p_kind,'questions',v_questions);
  elsif p_kind='twenty' then
    perform private.require_pro(v_couple,'game_twenty');
    if (p_args-'secret'-'mode')<>'{}'::jsonb or jsonb_typeof(p_args->'secret') is distinct from 'string' or jsonb_typeof(p_args->'mode') is distinct from 'string' then perform private.err('INVALID_ARGS'); end if;
    v_secret_text:=btrim(p_args->>'secret'); v_mode:=p_args->>'mode';
    if char_length(v_secret_text) not between 1 and 60 or v_secret_text~E'[\r\n]' or v_mode not in ('us','any') then perform private.err('INVALID_ARGS'); end if;
    v_state:=jsonb_build_object('holder',uid,'mode',v_mode,'asked',0,'phase','ask','pending',null);
    insert into public.games (id,couple_id,kind,turn_user,state,created_by) values (p_client_id,v_couple,'twenty',v_to,v_state,uid);
    insert into private.game_secrets (game_id,data) values (p_client_id,jsonb_build_object('secret',v_secret_text));
    v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
    perform private.notify_user(v_to,'game',v_name,v_name||' picked a secret for 20 questions',jsonb_build_object('couple_id',v_couple,'game_id',p_client_id,'kind','twenty'),'game:'||p_client_id::text);
    v_result:=jsonb_build_object('id',p_client_id,'kind','twenty');
  elsif p_kind='hunt' then
    perform private.require_pro(v_couple,'game_hunt');
    if (p_args-'prompt_id'-'custom'-'hours')<>'{}'::jsonb or jsonb_typeof(p_args->'hours') is distinct from 'number' or (p_args->>'hours') not in ('1','3','6','12','24') or ((p_args?'prompt_id')=(p_args?'custom')) then perform private.err('INVALID_ARGS'); end if;
    v_hours:=(p_args->>'hours')::int;
    if p_args?'prompt_id' then
      if jsonb_typeof(p_args->'prompt_id') is distinct from 'string' then perform private.err('INVALID_ARGS'); end if;
      v_prompt_id:=p_args->>'prompt_id'; select body into v_prompt_text from public.game_prompts where id=v_prompt_id and kind='hunt' and lang='en';
      if not found then perform private.err('INVALID_ARGS'); end if;
    else
      if jsonb_typeof(p_args->'custom') is distinct from 'string' then perform private.err('INVALID_ARGS'); end if;
      v_prompt_text:=btrim(p_args->>'custom');
      if char_length(v_prompt_text) not between 3 and 120 or v_prompt_text~E'[\r\n]' then perform private.err('INVALID_ARGS'); end if;
    end if;
    v_deadline:=now()+make_interval(hours=>v_hours); v_state:=jsonb_build_object('setter',uid,'prompt',v_prompt_text,'deadline',v_deadline);
    insert into public.games (id,couple_id,kind,turn_user,state,created_by) values (p_client_id,v_couple,'hunt',v_to,v_state,uid);
    v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
    perform private.notify_user(v_to,'game',v_name,v_name||' sent you a scavenger hunt',jsonb_build_object('couple_id',v_couple,'game_id',p_client_id,'kind','hunt'),'game:'||p_client_id::text);
    v_result:=jsonb_build_object('id',p_client_id,'kind','hunt');
  elsif p_kind='story' then
    perform private.require_pro(v_couple,'game_story');
    if (p_args-'line')<>'{}'::jsonb or jsonb_typeof(p_args->'line') is distinct from 'string' then perform private.err('INVALID_ARGS'); end if;
    v_initial_line:=btrim(p_args->>'line');
    if char_length(v_initial_line) not between 1 and 140 or v_initial_line~E'[\r\n]' then perform private.err('INVALID_ARGS'); end if;
    v_state:=jsonb_build_object('lines',1,'last_by',uid);
    insert into public.games (id,couple_id,kind,turn_user,state,created_by) values (p_client_id,v_couple,'story',v_to,v_state,uid);
    insert into public.game_moves (game_id,couple_id,user_id,kind,payload) values (p_client_id,v_couple,uid,'line',jsonb_build_object('text',v_initial_line));
    v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
    perform private.notify_user(v_to,'game',v_name,v_name||' started a story with you',jsonb_build_object('couple_id',v_couple,'game_id',p_client_id,'kind','story'),'game:'||p_client_id::text);
    v_result:=jsonb_build_object('id',p_client_id,'kind','story');
  end if;
  perform private.broadcast(v_couple,'game_started',jsonb_build_object('id',p_client_id,'kind',p_kind,'created_by',uid));
  return v_result;
end $$;

-- ---------------------------------------------------------------- after a block
create function private.hidden_after_block(p_couple uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.couples c
      join public.couple_members x on x.couple_id = c.id
      join public.couple_members y on y.couple_id = c.id and y.user_id <> x.user_id
      join private.blocks b on b.blocker_id = x.user_id and b.blocked_id = y.user_id
     where c.id = p_couple and c.status = 'archived')
$$;
revoke all on function private.hidden_after_block(uuid) from public, anon;
grant execute on function private.hidden_after_block(uuid) to authenticated;

drop policy memories_select on public.memories;
create policy memories_select on public.memories for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids())
         and (user_id = (select auth.uid()) or not private.hidden_after_block(couple_id)));

drop policy memories_obj_select on storage.objects;
create policy memories_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'memories'
         and (storage.foldername(name))[1] in (select c::text from private.get_my_readable_couple_ids() c)
         and ((storage.foldername(name))[2] = (select auth.uid())::text
              or (storage.foldername(name))[1] in (select c::text from private.get_my_readable_couple_ids() c
                                                    where not private.hidden_after_block(c))));

create or replace function public.delete_memory(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_partner uuid; v_path text;
begin
  -- Also the caller's own memory in a space that ended less than 30 days ago.
  delete from public.memories where id = p_id and user_id = uid and kind in ('photo', 'milestone')
     and (couple_id = private.active_couple_of(uid) or couple_id in (select private.get_my_archived_couple_ids()))
  returning storage_path into v_path;
  if not found then
    select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
    perform private.err('MEMORY_NOT_FOUND');
  end if;
  return v_path;
end $$;

-- ---------------------------------------------------------------- after a space ends, only your own rows
drop policy songs_select on public.songs;
create policy songs_select on public.songs for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and sender_id = (select auth.uid())));
drop policy focus_sessions_select on public.focus_sessions;
create policy focus_sessions_select on public.focus_sessions for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and user_id = (select auth.uid())));
drop policy draw_sessions_select on public.draw_sessions;
create policy draw_sessions_select on public.draw_sessions for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
         or (couple_id in (select private.get_my_archived_couple_ids()) and started_by = (select auth.uid())));

-- ---------------------------------------------------------------- files nobody needs
create function public.svc_dead_files(p_limit int default 500)
returns table (bucket text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
   where (o.bucket_id = 'exports'
          and (coalesce(o.updated_at, o.created_at) < now() - interval '7 days'
               or not exists (select 1 from auth.users u where u.id::text = split_part(o.name, '/', 1))))
      -- evidence_path is taken with or without the bucket name in front, so a proof is never lost to that.
      or (o.bucket_id = 'evidence'
          and ((o.created_at < now() - interval '1 day'
                and not exists (select 1 from private.reports r where r.evidence_path in (o.name, 'evidence/' || o.name)))
               or exists (select 1 from private.reports r where r.evidence_path in (o.name, 'evidence/' || o.name)
                           and (r.handled_at < now() - interval '30 days' or r.created_at < now() - interval '180 days'))))
      or (o.bucket_id in ('memories', 'doodles', 'voices')
          and o.created_at < now() - interval '7 days'
          and not exists (select 1 from private.used_paths u where u.name = o.name)
          and not private.is_reported_object(o.bucket_id, o.name))
   order by o.created_at
   limit least(greatest(p_limit, 1), 1000)
$$;

-- ---------------------------------------------------------------- account deletion also takes the exports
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
         or (o.bucket_id in ('avatars', 'exports') and (storage.foldername(o.name))[1] = p_user_id::text)) pr
    union all
    select 'voices/' || v.storage_path from public.morning_voices v where v.sender_id = p_user_id
    union all
    select 'doodles/' || d.photo_path from public.doodles d
      where d.sender_id = p_user_id and d.photo_path is not null
  ) s
  -- A reported file waits for its copy; svc_dead_files takes it later.
  where not private.is_reported_object(split_part(p, '/', 1), substr(p, strpos(p, '/') + 1));
  perform private.unpair_user(p_user_id);
  delete from public.vibe_checkins    where user_id = p_user_id;
  delete from public.prompt_responses where user_id = p_user_id;
  delete from public.date_swipes      where user_id = p_user_id;
  delete from public.vault_items      where created_by = p_user_id;
  delete from public.memories         where user_id = p_user_id;
  delete from public.places           where created_by = p_user_id;
  delete from public.home_cities      where user_id = p_user_id;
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

revoke all on function public.svc_claim_evidence(int), public.svc_finish_evidence(uuid, text), public.svc_dead_files(int)
  from public, anon, authenticated;
grant execute on function public.svc_claim_evidence(int), public.svc_finish_evidence(uuid, text), public.svc_dead_files(int)
  to service_role;
