-- Repair Listen Together quotas, reminders, replay receipts, and history pagination.

alter table private.listen_queue_adds
  add column if not exists couple_id uuid references public.couples(id) on delete cascade;

update private.listen_queue_adds a
set couple_id = coalesce(
  (select q.couple_id from public.listen_queue q where q.id=a.client_id and q.added_by=a.user_id),
  (select p.couple_id from public.listen_plays p
    where p.queue_id=a.client_id and p.added_by=a.user_id order by p.played_at desc limit 1),
  (select cm.couple_id from public.couple_members cm
    where cm.user_id=a.user_id and cm.joined_at<=a.created_at
      and (cm.left_at is null or cm.left_at>a.created_at)
    order by cm.joined_at desc limit 1)
)
where a.couple_id is null and a.client_id is not null;

drop index if exists private.listen_queue_adds_user_client_uq;
create unique index if not exists listen_queue_adds_couple_user_client_uq
  on private.listen_queue_adds(couple_id,user_id,client_id);

create or replace function private.listen_effective_end(p_ended timestamptz,p_started timestamptz)
returns timestamptz language sql immutable set search_path = '' as $$
  select coalesce(p_ended,p_started+interval '2 hours')
$$;
comment on function private.listen_effective_end(timestamptz,timestamptz)
  is 'The fixed two-hour interval does not depend on the session TimeZone.';

create index if not exists listen_sessions_started_by_started_at_idx
  on public.listen_sessions(started_by,started_at);
create index if not exists listen_sessions_history_cursor_idx
  on public.listen_sessions(couple_id,(private.listen_effective_end(ended_at,started_at)) desc,id desc);
create index if not exists listen_queue_adds_created_at_idx on private.listen_queue_adds(created_at);
create index if not exists listen_jam_attempts_created_at_idx on private.listen_jam_attempts(created_at);
create index if not exists listen_write_attempts_created_at_idx on private.listen_write_attempts(created_at);
create index if not exists listen_sessions_ended_at_purge_idx on public.listen_sessions(ended_at) where ended_at is not null;

create or replace function private.listen_next_at(p_weekday int,p_time time,p_tz text,p_from timestamptz)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare v_local_date date; v_date date; v_candidate timestamptz; v_i int;
begin
  if p_weekday not between 0 and 6 or p_time is null or p_tz is null or p_from is null
    or not private.is_valid_timezone(p_tz) then return null; end if;
  v_local_date := (p_from at time zone p_tz)::date;
  for v_i in 0..8 loop
    v_date := v_local_date + v_i;
    if extract(dow from v_date)::int=p_weekday then
      v_candidate := (v_date+p_time) at time zone p_tz;
      if v_candidate>p_from then return v_candidate; end if;
    end if;
  end loop;
  return null;
end $$;

create or replace function private.record_listen_write(p_kind text,p_daily_cap int)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_tz text;
  v_now timestamptz;
  v_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select timezone into v_tz from public.profiles where id=uid;
  v_tz:=coalesce(v_tz,'UTC');
  if not private.is_valid_timezone(v_tz) then perform private.err('INVALID_ARGS'); end if;
  v_now:=now();
  v_day:=(v_now at time zone v_tz)::date;
  v_day_start:=v_day::timestamp at time zone v_tz;
  v_day_end:=(v_day+1)::timestamp at time zone v_tz;
  perform pg_advisory_xact_lock(hashtextextended('listen-write:'||uid::text||':'||p_kind,0));
  if (select count(*) from private.listen_write_attempts
      where user_id=uid and kind=p_kind and created_at>=v_day_start and created_at<v_day_end)>=p_daily_cap then
    perform private.err('RATE_LIMITED');
  end if;
  insert into private.listen_write_attempts(user_id,kind) values(uid,p_kind);
end $$;

create or replace function public.start_listen(p_notify boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid;
  v_to uuid;
  v_id uuid;
  v_by uuid;
  v_start timestamptz;
  v_tz text;
  v_name text;
  v_created boolean := false;
  v_now timestamptz;
  v_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('listen:'||v_couple::text,0));
  update public.listen_sessions set ended_at=started_at+interval '2 hours'
    where couple_id=v_couple and ended_at is null and started_at<=now()-interval '2 hours';
  select id,started_by,started_at into v_id,v_by,v_start from public.listen_sessions
    where couple_id=v_couple and ended_at is null order by started_at desc limit 1;
  if v_id is null then
    select timezone into v_tz from public.profiles where id=uid;
    v_tz:=coalesce(v_tz,'UTC');
    if not private.is_valid_timezone(v_tz) then perform private.err('INVALID_ARGS'); end if;
    v_now:=now();
    v_day:=(v_now at time zone v_tz)::date;
    v_day_start:=v_day::timestamp at time zone v_tz;
    v_day_end:=(v_day+1)::timestamp at time zone v_tz;
    select count(*) into v_today from public.listen_sessions
      where started_by=uid and started_at>=v_day_start and started_at<v_day_end;
    if v_today>=20 then perform private.err('RATE_LIMITED'); end if;
    insert into public.listen_sessions(couple_id,started_by) values(v_couple,uid)
      returning id,started_by,started_at into v_id,v_by,v_start;
    v_created:=true;
  end if;
  if coalesce(p_notify,false) and v_created and v_by=uid and not private.is_asleep(v_to) then
    v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
    perform private.notify_user(v_to,'listen_invite',v_name,v_name||' opened your listening room. Join them?',
      jsonb_build_object('couple_id',v_couple,'session_id',v_id,'kind','listen_invite'),'listen:'||v_couple::text);
  end if;
  return jsonb_build_object('session_id',v_id,'started_by',v_by,'started_at',v_start,
    'server_ms',(extract(epoch from clock_timestamp())*1000)::bigint);
end $$;

create or replace function public.queue_add(p_client_id uuid,p_video_id text,p_title text,p_thumb text,p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid;
  v_to uuid;
  v_next uuid;
  v_title text := nullif(btrim(p_title),'');
  v_note text := nullif(btrim(p_note),'');
  v_n int;
  v_tz text;
  v_now timestamptz;
  v_day date;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_today int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('listen-queue:'||v_couple::text,0));
  if p_client_id is null or p_video_id is null or p_video_id !~ '^[A-Za-z0-9_-]{11}$'
    or v_title is null or char_length(v_title)>200
    or (p_thumb is not null and (char_length(p_thumb)>500 or p_thumb !~ '^https://i[0-9]?\.ytimg\.com/'))
    or (v_note is not null and (char_length(v_note)>80 or v_note ~ '[\r\n]')) then
    perform private.err('INVALID_ARGS');
  end if;
  if exists(select 1 from private.listen_queue_adds
      where user_id=uid and couple_id=v_couple and client_id=p_client_id) then return p_client_id; end if;
  if exists(select 1 from public.listen_queue where id=p_client_id) then
    if exists(select 1 from public.listen_queue where id=p_client_id and couple_id=v_couple and added_by=uid) then return p_client_id; end if;
    perform private.err('INVALID_ARGS');
  end if;
  if exists(select 1 from public.listen_queue where couple_id=v_couple and video_id=p_video_id) then
    perform private.err('ALREADY_QUEUED');
  end if;
  select count(*) into v_n from public.listen_queue where couple_id=v_couple;
  if v_n>=50 then perform private.err('QUEUE_FULL'); end if;
  insert into public.listen_rooms(couple_id) values(v_couple) on conflict do nothing;
  select next_pick into v_next from public.listen_rooms where couple_id=v_couple for update;
  if v_next is not null and v_next<>uid then perform private.err('NOT_YOUR_PICK'); end if;
  select timezone into v_tz from public.profiles where id=uid;
  v_tz:=coalesce(v_tz,'UTC');
  if not private.is_valid_timezone(v_tz) then perform private.err('INVALID_ARGS'); end if;
  v_now:=now();
  v_day:=(v_now at time zone v_tz)::date;
  v_day_start:=v_day::timestamp at time zone v_tz;
  v_day_end:=(v_day+1)::timestamp at time zone v_tz;
  perform pg_advisory_xact_lock(hashtextextended('listen-queue-add:'||uid::text,0));
  select count(*) into v_today from private.listen_queue_adds
    where user_id=uid and created_at>=v_day_start and created_at<v_day_end;
  if v_today>=100 then perform private.err('RATE_LIMITED'); end if;
  insert into private.listen_queue_adds(user_id,couple_id,client_id) values(uid,v_couple,p_client_id);
  insert into public.listen_queue(id,couple_id,added_by,video_id,title,thumb,note,position)
    values(p_client_id,v_couple,uid,p_video_id,v_title,p_thumb,v_note,v_n+1);
  update public.listen_rooms set next_pick=v_to,updated_at=now() where couple_id=v_couple;
  perform private.broadcast(v_couple,'listen_queue',jsonb_build_object('couple_id',v_couple));
  return p_client_id;
end $$;

create or replace function public.listen_heart(p_session_id uuid,p_video_id text,p_position_ms int)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; s public.listen_sessions;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform private.require_pro(v_couple,'listen_hearts');
  if p_position_ms is null or p_position_ms not between 0 and 86400000
    or p_video_id is null or p_video_id !~ '^[A-Za-z0-9_-]{11}$' then perform private.err('INVALID_ARGS'); end if;
  select * into s from public.listen_sessions
    where id=p_session_id and couple_id=v_couple and ended_at is null and started_at>now()-interval '2 hours'
    for update;
  if not found then perform private.err('LISTEN_NOT_OPEN'); end if;
  perform pg_advisory_xact_lock(hashtextextended('listen-heart:'||p_session_id::text||':'||uid::text,0));
  if (select count(*) from public.listen_hearts where session_id=s.id and user_id=uid)>=300 then
    perform private.err('RATE_LIMITED');
  end if;
  insert into public.listen_hearts(session_id,couple_id,video_id,user_id,position_ms)
    values(s.id,v_couple,p_video_id,uid,p_position_ms);
end $$;

create or replace function public.save_listen_to_soundtrack(p_session_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; s public.listen_sessions; v_count int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform private.require_pro(v_couple,'listen_save');
  select * into s from public.listen_sessions where id=p_session_id and couple_id=v_couple for update;
  if not found then perform private.err('LISTEN_NOT_OPEN'); end if;
  if s.ended_at is null then
    if s.started_at>now()-interval '2 hours' then perform private.err('LISTEN_NOT_ENDED'); end if;
    update public.listen_sessions set ended_at=started_at+interval '2 hours' where id=s.id returning * into s;
  end if;
  if s.saved_at is not null then return 0; end if;
  perform private.record_listen_write('save_listen_to_soundtrack',50);
  insert into public.songs(id,couple_id,sender_id,recipient_id,provider,url,title,art_url,note,opened_at)
    select gen_random_uuid(),v_couple,coalesce(p.added_by,s.started_by),
      case when coalesce(p.added_by,s.started_by)=uid then v_to else uid end,
      'youtube','https://www.youtube.com/watch?v='||p.video_id,p.title,
      case when p.thumb is not null and private.valid_song_art(p.thumb) then p.thumb
        else 'https://i.ytimg.com/vi/'||p.video_id||'/hqdefault.jpg' end,
      p.note,now()
    from public.listen_plays p
    where p.session_id=s.id and p.outcome='played'
      and private.valid_song_url('youtube','https://www.youtube.com/watch?v='||p.video_id)
    order by p.played_at,p.id;
  get diagnostics v_count=row_count;
  update public.listen_sessions set saved_at=now() where id=s.id;
  return v_count;
end $$;

drop function if exists public.listen_history(int,timestamptz);
create function public.listen_history(p_limit int default 20,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_rows jsonb;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform private.require_pro(v_couple,'listen_history');
  select coalesce(jsonb_agg(x.item order by x.effective_ended_at desc,x.id desc),'[]'::jsonb) into v_rows
  from (
    select s.id,private.listen_effective_end(s.ended_at,s.started_at) effective_ended_at,
      jsonb_build_object('session_id',s.id,'started_at',s.started_at,
        'ended_at',private.listen_effective_end(s.ended_at,s.started_at),'plays',
        coalesce((select jsonb_agg(jsonb_build_object('video_id',p.video_id,'title',p.title,'thumb',p.thumb,'note',p.note,
          'added_by',p.added_by,'outcome',p.outcome,
          'hearts',(select count(*)::int from public.listen_hearts h where h.session_id=p.session_id and h.video_id=p.video_id))
          order by p.played_at,p.id) from public.listen_plays p where p.session_id=s.id),'[]'::jsonb)) item
    from public.listen_sessions s
    where s.couple_id=v_couple
      and (s.ended_at is not null or s.started_at<=now()-interval '2 hours')
      and (p_before is null
        or (p_before_id is null and private.listen_effective_end(s.ended_at,s.started_at)<p_before)
        or (p_before_id is not null
          and (private.listen_effective_end(s.ended_at,s.started_at),s.id)<(p_before,p_before_id)))
    order by private.listen_effective_end(s.ended_at,s.started_at) desc,s.id desc
    limit greatest(1,least(coalesce(p_limit,20),50))
  ) x;
  return v_rows;
end $$;

create or replace function public.set_listen_date(p_weekday int,p_local_time time)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid;
  v_to uuid;
  v_tz text;
  v_free boolean := false;
  v_row public.listen_dates;
  v_next_at timestamptz;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  if p_weekday is null or p_weekday not between 0 and 6 or p_local_time is null then
    perform private.err('INVALID_ARGS');
  end if;
  select timezone,first_listen_date_used into v_tz,v_free from public.profiles where id=uid for update;
  v_tz:=coalesce(v_tz,'UTC');
  if not private.is_valid_timezone(v_tz) then perform private.err('INVALID_ARGS'); end if;
  v_next_at:=private.listen_next_at(p_weekday,p_local_time,v_tz,now());
  if v_next_at is null then perform private.err('INVALID_ARGS'); end if;
  if not private.is_couple_premium(v_couple) then
    if not v_free then
      v_free:=true;
      update public.profiles set first_listen_date_used=true where id=uid;
    else perform private.require_pro(v_couple,'listen_date'); end if;
  else v_free:=false; end if;
  perform private.record_listen_write('listen_date',30);
  insert into public.listen_dates(couple_id,weekday,local_time,tz_owner,created_by,free,active,next_at)
    values(v_couple,p_weekday,p_local_time,uid,uid,v_free,true,v_next_at)
    on conflict(couple_id) do update set weekday=excluded.weekday,local_time=excluded.local_time,
      tz_owner=excluded.tz_owner,created_by=excluded.created_by,free=excluded.free,
      active=true,next_at=excluded.next_at,last_reminded_at=null
    returning * into v_row;
  return to_jsonb(v_row);
end $$;

create or replace function private.purge_listen_ledgers()
returns void language plpgsql security definer set search_path = '' as $$
declare v_cutoff timestamptz := now()-interval '2 days';
begin
  delete from private.listen_write_attempts where created_at<v_cutoff;
  delete from private.listen_queue_adds where created_at<v_cutoff;
  delete from private.listen_jam_attempts where created_at<v_cutoff;
  delete from private.listen_end_summaries e using public.listen_sessions s
    where s.id=e.session_id and s.ended_at<v_cutoff;
end $$;

create or replace function private.enqueue_listen_dates()
returns void language plpgsql security definer set search_path = '' as $$
declare
  d public.listen_dates;
  m record;
  v_owner_zone text;
  v_zone text;
  v_time text;
  v_premium boolean;
  v_next_at timestamptz;
  v_bad_user uuid;
  v_bad_zone text;
begin
  begin
    perform private.purge_listen_ledgers();
  exception when others then
    raise warning 'listen-dates ledger purge failed: %',sqlerrm;
  end;
  for d in select * from public.listen_dates
      where active and next_at-interval '10 minutes'<=now()
        and (next_at<=now() or last_reminded_at is null or last_reminded_at<next_at-interval '10 minutes')
      for update skip locked
  loop
    begin
      select coalesce(p.timezone,'UTC') into v_owner_zone
        from public.profiles p where p.id=d.tz_owner;
      v_owner_zone:=coalesce(v_owner_zone,'UTC');
      if not private.is_valid_timezone(v_owner_zone) then
        raise warning 'listen-dates skipping couple %, invalid owner timezone for %: %',
          d.couple_id,d.tz_owner,v_owner_zone;
        continue;
      end if;

      v_bad_user:=null;
      v_bad_zone:=null;
      select cm.user_id,coalesce(p.timezone,'UTC') into v_bad_user,v_bad_zone
        from public.couple_members cm
        left join public.profiles p on p.id=cm.user_id
        where cm.couple_id=d.couple_id and cm.left_at is null
          and not private.is_valid_timezone(coalesce(p.timezone,'UTC'))
        order by cm.user_id limit 1;
      if v_bad_user is not null then
        raise warning 'listen-dates skipping couple %, invalid member timezone for %: %',
          d.couple_id,v_bad_user,v_bad_zone;
        continue;
      end if;

      select private.is_couple_premium(d.couple_id) into v_premium;
      if d.next_at<=now() or (not v_premium and not d.free) then
        v_next_at:=private.listen_next_at(d.weekday,d.local_time,v_owner_zone,greatest(d.next_at,now()));
        if v_next_at is null then
          raise warning 'listen-dates skipping couple %, could not calculate next slot',d.couple_id;
          continue;
        end if;
        update public.listen_dates set next_at=v_next_at,last_reminded_at=null where couple_id=d.couple_id;
        d.next_at:=v_next_at;
        if not v_premium and not d.free then continue; end if;
        if v_next_at>now()+interval '10 minutes' then continue; end if;
      end if;

      for m in
        select cm.user_id,coalesce(p.timezone,'UTC') as member_zone
        from public.couple_members cm
        left join public.profiles p on p.id=cm.user_id
        where cm.couple_id=d.couple_id and cm.left_at is null order by cm.user_id
      loop
        v_zone:=m.member_zone;
        v_time:=lower(to_char(d.next_at at time zone v_zone,'FMHH12:MI am'));
        perform private.notify_user(m.user_id,'listen_date','Listening date',
          'At '||v_time||'. Start your call, then open the room.',
          jsonb_build_object('couple_id',d.couple_id,'kind','listen_date'),'listen_date:'||d.couple_id::text);
      end loop;
      v_next_at:=private.listen_next_at(d.weekday,d.local_time,v_owner_zone,greatest(d.next_at,now()));
      if v_next_at is null then raise exception 'could not calculate following slot'; end if;
      update public.listen_dates set last_reminded_at=now(),next_at=v_next_at,
        active=case when d.free then false else active end where couple_id=d.couple_id;
    exception when others then
      raise warning 'listen-dates skipped couple %: %',d.couple_id,sqlerrm;
    end;
  end loop;
end $$;

revoke all on function private.record_listen_write(text,int),private.purge_listen_ledgers(),
  private.listen_next_at(int,time,text,timestamptz),
  private.listen_effective_end(timestamptz,timestamptz),private.enqueue_listen_dates()
  from public,anon,authenticated;
revoke all on function public.start_listen(boolean),public.queue_add(uuid,text,text,text,text),
  public.listen_heart(uuid,text,int),public.save_listen_to_soundtrack(uuid),
  public.listen_history(int,timestamptz,uuid),public.set_listen_date(int,time)
  from public,anon;
grant execute on function public.start_listen(boolean),public.queue_add(uuid,text,text,text,text),
  public.listen_heart(uuid,text,int),public.save_listen_to_soundtrack(uuid),
  public.listen_history(int,timestamptz,uuid),public.set_listen_date(int,time)
  to authenticated;

do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping listen-dates registration';
    return;
  end if;
  begin
    execute 'select cron.unschedule(jobid) from cron.job where jobname=$1' using 'listen-dates';
    execute 'select cron.schedule($1,$2,$3)'
      using 'listen-dates','*/5 * * * *','select private.enqueue_listen_dates()';
  exception when others then
    raise exception 'listen-dates cron registration failed: %',sqlerrm;
  end;
end $$;
