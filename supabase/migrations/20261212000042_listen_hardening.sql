-- Harden Listen Together retries, session closure, reminders and write limits.

alter table private.listen_queue_adds add column if not exists client_id uuid;
create unique index if not exists listen_queue_adds_user_client_uq
  on private.listen_queue_adds(user_id, client_id);

create table private.listen_end_summaries (
  session_id uuid primary key references public.listen_sessions(id) on delete cascade,
  summary jsonb not null
);
alter table private.listen_end_summaries enable row level security;
revoke all on private.listen_end_summaries from public, anon, authenticated;

create table private.listen_write_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now()
);
create index listen_write_attempts_user_kind_time_idx
  on private.listen_write_attempts(user_id, kind, created_at);
alter table private.listen_write_attempts enable row level security;
revoke all on private.listen_write_attempts from public, anon, authenticated;

create or replace function private.record_listen_write(p_kind text, p_daily_cap int)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_tz text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select timezone into v_tz from public.profiles where id=uid;
  perform pg_advisory_xact_lock(hashtextextended('listen-write:'||uid::text||':'||p_kind,0));
  if (select count(*) from private.listen_write_attempts
      where user_id=uid and kind=p_kind
        and (created_at at time zone coalesce(v_tz,'UTC'))::date=(now() at time zone coalesce(v_tz,'UTC'))::date)>=p_daily_cap then
    perform private.err('RATE_LIMITED');
  end if;
  insert into private.listen_write_attempts(user_id,kind) values(uid,p_kind);
end $$;
revoke all on function private.record_listen_write(text,int) from public, anon, authenticated;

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
    select coalesce(jsonb_agg(jsonb_build_object('video_id',p.video_id,'title',p.title,'thumb',p.thumb,'note',p.note,'added_by',p.added_by,'outcome',p.outcome)
      order by p.played_at,p.id),'[]'::jsonb) into v_plays from public.listen_plays p where p.session_id=s.id;
    v_summary:=jsonb_build_object('session_id',s.id,'started_at',s.started_at,'ended_at',s.ended_at,'plays',v_plays);
    insert into private.listen_end_summaries(session_id,summary) values(s.id,v_summary) on conflict(session_id) do nothing;
    return v_summary;
  end if;
  perform private.record_listen_write('end_listen',100);
  update public.listen_sessions set ended_at=case
    when started_at<=now()-interval '2 hours' then started_at+interval '2 hours'
    else now() end where id=s.id returning * into s;
  select coalesce(jsonb_agg(jsonb_build_object('video_id',p.video_id,'title',p.title,'thumb',p.thumb,'note',p.note,'added_by',p.added_by,'outcome',p.outcome)
    order by p.played_at,p.id),'[]'::jsonb) into v_plays from public.listen_plays p where p.session_id=s.id;
  v_summary:=jsonb_build_object('session_id',s.id,'started_at',s.started_at,'ended_at',s.ended_at,'plays',v_plays);
  insert into private.listen_end_summaries(session_id,summary) values(s.id,v_summary);
  perform private.broadcast(v_couple,'listen_ended',v_summary);
  return v_summary;
end $$;

create or replace function public.queue_add(p_client_id uuid,p_video_id text,p_title text,p_thumb text,p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_next uuid; v_title text:=nullif(btrim(p_title),''); v_note text:=nullif(btrim(p_note),''); v_n int; v_tz text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('listen-queue:'||v_couple::text,0));
  if p_client_id is null or p_video_id is null or p_video_id !~ '^[A-Za-z0-9_-]{11}$'
    or v_title is null or char_length(v_title)>200
    or (p_thumb is not null and (char_length(p_thumb)>500 or p_thumb !~ '^https://i[0-9]?\.ytimg\.com/'))
    or (v_note is not null and (char_length(v_note)>80 or v_note ~ '[\r\n]')) then perform private.err('INVALID_ARGS'); end if;
  if exists(select 1 from private.listen_queue_adds where user_id=uid and client_id=p_client_id) then return p_client_id; end if;
  if exists(select 1 from public.listen_queue where id=p_client_id) then
    if exists(select 1 from public.listen_queue where id=p_client_id and couple_id=v_couple and added_by=uid) then return p_client_id; end if;
    perform private.err('INVALID_ARGS');
  end if;
  if exists(select 1 from public.listen_queue where couple_id=v_couple and video_id=p_video_id) then perform private.err('ALREADY_QUEUED'); end if;
  select count(*) into v_n from public.listen_queue where couple_id=v_couple;
  if v_n>=50 then perform private.err('QUEUE_FULL'); end if;
  insert into public.listen_rooms(couple_id) values(v_couple) on conflict do nothing;
  select next_pick into v_next from public.listen_rooms where couple_id=v_couple for update;
  if v_next is not null and v_next<>uid then perform private.err('NOT_YOUR_PICK'); end if;
  select timezone into v_tz from public.profiles where id=uid;
  perform pg_advisory_xact_lock(hashtextextended('listen-queue-add:'||uid::text,0));
  if (select count(*) from private.listen_queue_adds where user_id=uid and (created_at at time zone coalesce(v_tz,'UTC'))::date=(now() at time zone coalesce(v_tz,'UTC'))::date)>=100 then perform private.err('RATE_LIMITED'); end if;
  insert into private.listen_queue_adds(user_id,client_id) values(uid,p_client_id);
  insert into public.listen_queue(id,couple_id,added_by,video_id,title,thumb,note,position)
    values(p_client_id,v_couple,uid,p_video_id,v_title,p_thumb,v_note,v_n+1);
  update public.listen_rooms set next_pick=v_to,updated_at=now() where couple_id=v_couple;
  perform private.broadcast(v_couple,'listen_queue',jsonb_build_object('couple_id',v_couple));
  return p_client_id;
end $$;

create or replace function public.queue_remove(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('listen-queue:'||v_couple::text,0));
  if not exists(select 1 from public.listen_queue where id=p_id and couple_id=v_couple and added_by=uid) then perform private.err('INVALID_ARGS'); end if;
  perform private.record_listen_write('queue_remove',200);
  delete from public.listen_queue where id=p_id and couple_id=v_couple;
  update public.listen_queue set position=position+1000 where couple_id=v_couple;
  with ranked as (select id,row_number() over(order by position asc,id) as n from public.listen_queue where couple_id=v_couple)
    update public.listen_queue q set position=r.n from ranked r where q.id=r.id;
  perform private.broadcast(v_couple,'listen_queue',jsonb_build_object('couple_id',v_couple));
end $$;

create or replace function public.queue_move(p_id uuid,p_to int)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; v_pos int; v_target int; v_n int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_partner from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('listen-queue:'||v_couple::text,0));
  select position into v_pos from public.listen_queue where id=p_id and couple_id=v_couple;
  if not found then perform private.err('INVALID_ARGS'); end if;
  perform private.record_listen_write('queue_move',300);
  select count(*) into v_n from public.listen_queue where couple_id=v_couple;
  v_target:=greatest(1,least(coalesce(p_to,1),v_n));
  update public.listen_queue set position=position+1000 where couple_id=v_couple;
  with ordered as (
    select id,row_number() over(order by case when id=p_id then v_target
      when v_target<v_pos and position-1000>=v_target and position-1000<v_pos then position-999
      when v_target>v_pos and position-1000>v_pos and position-1000<=v_target then position-1001
      else position-1000 end, id) n
    from public.listen_queue where couple_id=v_couple
  ) update public.listen_queue q set position=o.n from ordered o where q.id=o.id;
  perform private.broadcast(v_couple,'listen_queue',jsonb_build_object('couple_id',v_couple));
end $$;

create or replace function public.listen_pass_pick()
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_next uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  insert into public.listen_rooms(couple_id) values(v_couple) on conflict do nothing;
  select next_pick into v_next from public.listen_rooms where couple_id=v_couple for update;
  perform private.record_listen_write('listen_pass_pick',100);
  v_next:=case when v_next=v_to then uid else v_to end;
  update public.listen_rooms set next_pick=v_next,updated_at=now() where couple_id=v_couple;
  perform private.broadcast(v_couple,'listen_queue',jsonb_build_object('couple_id',v_couple,'next_pick',v_next));
  return v_next;
end $$;

create or replace function public.listen_mark(p_session_id uuid,p_queue_id uuid,p_outcome text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; s public.listen_sessions; q public.listen_queue;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  if p_outcome is null or p_outcome not in ('played','skipped','blocked') then perform private.err('INVALID_ARGS'); end if;
  perform pg_advisory_xact_lock(hashtextextended('listen-queue:'||v_couple::text,0));
  select * into s from public.listen_sessions where id=p_session_id and couple_id=v_couple and ended_at is null and started_at>now()-interval '2 hours' for update;
  if not found then perform private.err('LISTEN_NOT_OPEN'); end if;
  if exists(select 1 from public.listen_plays where session_id=s.id and queue_id=p_queue_id) then return; end if;
  select * into q from public.listen_queue where id=p_queue_id and couple_id=v_couple for update;
  if not found then return; end if;
  perform private.record_listen_write('listen_mark',500);
  insert into public.listen_plays(session_id,couple_id,queue_id,video_id,title,thumb,note,added_by,outcome)
    values(s.id,v_couple,q.id,q.video_id,q.title,q.thumb,q.note,q.added_by,p_outcome) on conflict(session_id,queue_id) do nothing;
  delete from public.listen_queue where id=q.id and couple_id=v_couple;
  update public.listen_queue set position=position+1000 where couple_id=v_couple;
  with ranked as (select id,row_number() over(order by position asc,id) n from public.listen_queue where couple_id=v_couple)
    update public.listen_queue q2 set position=r.n from ranked r where q2.id=r.id;
  perform private.broadcast(v_couple,'listen_queue',jsonb_build_object('couple_id',v_couple));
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
    select gen_random_uuid(),v_couple,coalesce(p.added_by,s.started_by),case when coalesce(p.added_by,s.started_by)=uid then v_to else uid end,
      'youtube','https://www.youtube.com/watch?v='||p.video_id,p.title,p.thumb,p.note,now()
    from public.listen_plays p where p.session_id=s.id and p.outcome='played'
      and private.valid_song_url('youtube','https://www.youtube.com/watch?v='||p.video_id)
      and private.valid_song_art(p.thumb)
    order by p.played_at,p.id;
  get diagnostics v_count=row_count;
  update public.listen_sessions set saved_at=now() where id=s.id;
  return v_count;
end $$;

create or replace function public.listen_history(p_limit int default 20,p_before timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_rows jsonb;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform private.require_pro(v_couple,'listen_history');
  select coalesce(jsonb_agg(x.item order by x.effective_ended_at desc),'[]'::jsonb) into v_rows from (
    select coalesce(s.ended_at,s.started_at+interval '2 hours') effective_ended_at,
      jsonb_build_object('session_id',s.id,'started_at',s.started_at,
        'ended_at',coalesce(s.ended_at,s.started_at+interval '2 hours'),'plays',
        coalesce((select jsonb_agg(jsonb_build_object('video_id',p.video_id,'title',p.title,'thumb',p.thumb,'note',p.note,'added_by',p.added_by,'outcome',p.outcome,
          'hearts',(select count(*)::int from public.listen_hearts h where h.session_id=p.session_id and h.video_id=p.video_id)) order by p.played_at,p.id)
          from public.listen_plays p where p.session_id=s.id),'[]'::jsonb)) item
    from public.listen_sessions s where s.couple_id=v_couple
      and (s.ended_at is not null or s.started_at<=now()-interval '2 hours')
      and (p_before is null or coalesce(s.ended_at,s.started_at+interval '2 hours')<p_before)
    order by coalesce(s.ended_at,s.started_at+interval '2 hours') desc
    limit greatest(1,least(coalesce(p_limit,20),50))
  ) x;
  return v_rows;
end $$;

create or replace function public.set_listen_date(p_weekday int,p_local_time time)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_tz text; v_free boolean:=false; v_row public.listen_dates;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  if p_weekday is null or p_weekday not between 0 and 6 or p_local_time is null then perform private.err('INVALID_ARGS'); end if;
  select timezone,first_listen_date_used into v_tz,v_free from public.profiles where id=uid for update;
  if not private.is_couple_premium(v_couple) then
    if not v_free then
      v_free:=true;
      update public.profiles set first_listen_date_used=true where id=uid;
    else perform private.require_pro(v_couple,'listen_date'); end if;
  else v_free:=false; end if;
  perform private.record_listen_write('listen_date',30);
  insert into public.listen_dates(couple_id,weekday,local_time,tz_owner,created_by,free,active,next_at)
    values(v_couple,p_weekday,p_local_time,uid,uid,v_free,true,private.listen_next_at(p_weekday,p_local_time,coalesce(v_tz,'UTC'),now()))
    on conflict(couple_id) do update set weekday=excluded.weekday,local_time=excluded.local_time,tz_owner=excluded.tz_owner,
      created_by=excluded.created_by,free=excluded.free,active=true,next_at=excluded.next_at,last_reminded_at=null
    returning * into v_row;
  return to_jsonb(v_row);
end $$;

create or replace function public.clear_listen_date()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  if exists(select 1 from public.listen_dates where couple_id=v_couple) then
    perform private.record_listen_write('listen_date',30);
    delete from public.listen_dates where couple_id=v_couple;
  end if;
end $$;

create or replace function private.enqueue_listen_dates()
returns void language plpgsql security definer set search_path = '' as $$
declare d public.listen_dates; m record; v_zone text; v_time text; v_premium boolean;
begin
  for d in select * from public.listen_dates where active and next_at-interval '10 minutes'<=now()
    and (next_at<=now() or last_reminded_at is null or last_reminded_at<next_at-interval '10 minutes') for update skip locked
  loop
    select private.is_couple_premium(d.couple_id) into v_premium;
    if d.next_at<=now() or (not v_premium and not d.free) then
      -- Missed slots and lapsed paid dates advance quietly. A missed free slot remains available next week.
      update public.listen_dates set next_at=private.listen_next_at(d.weekday,d.local_time,
          coalesce((select timezone from public.profiles where id=d.tz_owner),'UTC'),greatest(d.next_at,now())+interval '1 minute')
        where couple_id=d.couple_id;
      continue;
    end if;
    for m in select cm.user_id from public.couple_members cm where cm.couple_id=d.couple_id and cm.left_at is null order by cm.user_id
    loop
      select coalesce(p.timezone,'UTC') into v_zone from public.profiles p where p.id=m.user_id;
      v_time:=lower(to_char(d.next_at at time zone coalesce(v_zone,'UTC'),'FMHH12:MI am'));
      perform private.notify_user(m.user_id,'listen_date','Listening date','At '||v_time||'. Start your call, then open the room.',
        jsonb_build_object('couple_id',d.couple_id,'kind','listen_date'),'listen_date:'||d.couple_id::text);
    end loop;
    update public.listen_dates set last_reminded_at=now(),
      next_at=private.listen_next_at(d.weekday,d.local_time,coalesce((select timezone from public.profiles where id=d.tz_owner),'UTC'),greatest(d.next_at,now())+interval '1 minute'),
      active=case when d.free then false else active end where couple_id=d.couple_id;
  end loop;
end $$;

revoke all on function public.end_listen(uuid),public.queue_add(uuid,text,text,text,text),public.queue_remove(uuid),public.queue_move(uuid,int),
  public.listen_pass_pick(),public.listen_mark(uuid,uuid,text),public.save_listen_to_soundtrack(uuid),public.listen_history(int,timestamptz),
  public.set_listen_date(int,time),public.clear_listen_date(),private.enqueue_listen_dates() from public,anon;
grant execute on function public.end_listen(uuid),public.queue_add(uuid,text,text,text,text),public.queue_remove(uuid),public.queue_move(uuid,int),
  public.listen_pass_pick(),public.listen_mark(uuid,uuid,text),public.save_listen_to_soundtrack(uuid),public.listen_history(int,timestamptz),
  public.set_listen_date(int,time),public.clear_listen_date() to authenticated;
revoke all on function private.enqueue_listen_dates() from public,anon,authenticated;
