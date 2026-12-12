-- Listen together: private queue, synchronized listening sessions and weekly reminders.

alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('vibe','vibe_urgent','prompt_answered','date_match','memory_added','digest',
    'entitlement_refresh','visit_live_activity','tap','heartbeat','tuck_in','letter_sent','letter_opened','weather_updated',
    'hug','touch','game_round','voice','call_proposal','doodle','ritual','trial_reminder',
    'song','focus','draw','game','listen_invite','listen_jam','listen_date'));

create or replace function private.notify_category(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'tap' then 'hearts' when 'heartbeat' then 'hearts' when 'hug' then 'hearts' when 'touch' then 'hearts'
    when 'tuck_in' then 'hearts' when 'letter_sent' then 'hearts' when 'letter_opened' then 'hearts'
    when 'prompt_answered' then 'prompt'
    when 'voice' then 'voice'
    when 'doodle' then 'doodles' when 'memory_added' then 'doodles' when 'song' then 'doodles' when 'draw' then 'doodles'
    when 'listen_invite' then 'doodles' when 'listen_jam' then 'doodles'
    when 'vibe' then 'call' when 'vibe_urgent' then 'call' when 'call_proposal' then 'call'
    when 'visit_live_activity' then 'visit'
    when 'ritual' then 'rituals' when 'game_round' then 'rituals' when 'date_match' then 'rituals' when 'focus' then 'rituals'
    when 'listen_date' then 'rituals'
    when 'game' then 'games'
    when 'digest' then 'digest'
    else null
  end
$$;

create table public.listen_rooms (
  couple_id uuid primary key references public.couples(id) on delete cascade,
  next_pick uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table public.listen_queue (
  id uuid primary key,
  couple_id uuid not null references public.couples(id) on delete cascade,
  added_by uuid not null references auth.users(id) on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null check (char_length(title) between 1 and 200),
  thumb text check (thumb is null or (char_length(thumb) <= 500 and thumb ~ '^https://i[0-9]?\.ytimg\.com/')),
  note text check (note is null or (char_length(note) <= 80 and note !~ '[\r\n]')),
  position int not null,
  created_at timestamptz not null default now(),
  unique(couple_id, video_id)
);
create index listen_queue_position_idx on public.listen_queue(couple_id, position);
create table public.listen_sessions (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null references public.couples(id) on delete cascade,
  started_by uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  saved_at timestamptz
);
create unique index listen_sessions_one_open_uq on public.listen_sessions(couple_id) where ended_at is null;
create index listen_sessions_history_idx on public.listen_sessions(couple_id, ended_at desc) where ended_at is not null;
create table public.listen_plays (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.listen_sessions(id) on delete cascade,
  couple_id uuid not null references public.couples(id) on delete cascade,
  queue_id uuid not null,
  video_id text not null,
  title text not null,
  thumb text,
  note text,
  added_by uuid references auth.users(id) on delete set null,
  outcome text not null check (outcome in ('played','skipped','blocked')),
  played_at timestamptz not null default now(),
  unique(session_id, queue_id)
);
create index listen_plays_order_idx on public.listen_plays(session_id, played_at, id);
create table public.listen_hearts (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.listen_sessions(id) on delete cascade,
  couple_id uuid not null references public.couples(id) on delete cascade,
  video_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  position_ms int not null check (position_ms between 0 and 86400000),
  created_at timestamptz not null default now()
);
create index listen_hearts_count_idx on public.listen_hearts(session_id, video_id);
create table public.listen_dates (
  couple_id uuid primary key references public.couples(id) on delete cascade,
  weekday int not null check (weekday between 0 and 6),
  local_time time not null,
  tz_owner uuid not null references auth.users(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  free boolean not null default false,
  active boolean not null default true,
  next_at timestamptz not null,
  last_reminded_at timestamptz
);
alter table public.profiles add column if not exists first_listen_date_used boolean not null default false;

create table private.listen_jam_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table private.listen_queue_adds (
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index listen_jam_attempts_user_time_idx on private.listen_jam_attempts(user_id,created_at desc);
create index listen_queue_adds_user_time_idx on private.listen_queue_adds(user_id,created_at desc);
revoke all on private.listen_jam_attempts,private.listen_queue_adds from public, anon, authenticated;

revoke all on public.listen_rooms, public.listen_queue, public.listen_sessions, public.listen_plays, public.listen_hearts, public.listen_dates from anon, authenticated;
grant select on public.listen_rooms, public.listen_queue, public.listen_sessions, public.listen_dates to authenticated;
grant all on public.listen_rooms, public.listen_queue, public.listen_sessions, public.listen_plays, public.listen_hearts, public.listen_dates to service_role;
alter table public.listen_rooms enable row level security;
alter table public.listen_queue enable row level security;
alter table public.listen_sessions enable row level security;
alter table public.listen_plays enable row level security;
alter table public.listen_hearts enable row level security;
alter table public.listen_dates enable row level security;
-- ADR-023: an archived couple is readable per row, only for the rows I authored. The room itself is active-only.
create policy listen_rooms_select on public.listen_rooms for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids()));
create policy listen_queue_select on public.listen_queue for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
    or (couple_id in (select private.get_my_archived_couple_ids()) and added_by = (select auth.uid())));
create policy listen_sessions_select on public.listen_sessions for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
    or (couple_id in (select private.get_my_archived_couple_ids()) and started_by = (select auth.uid())));
create policy listen_dates_select on public.listen_dates for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
    or (couple_id in (select private.get_my_archived_couple_ids()) and created_by = (select auth.uid())));

create or replace function private.listen_open(p_couple uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_couple=(select private.get_my_couple_id()),false)
    and exists(select 1 from public.listen_sessions s where s.couple_id=p_couple and s.ended_at is null and s.started_at > now()-interval '2 hours')
$$;

create or replace function private.listen_next_at(p_weekday int,p_time time,p_tz text,p_from timestamptz)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare v_local_date date; v_date date; v_candidate timestamptz; v_i int;
begin
  if p_weekday not between 0 and 6 or p_time is null or p_tz is null or p_from is null then return null; end if;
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

create policy "couple members listen live (read)" on realtime.messages for select to authenticated
  using (extension in ('broadcast','presence')
    and (select realtime.topic())='listen:'||(select private.get_my_couple_id())::text
    and private.listen_open((select private.get_my_couple_id())));
create policy "couple members listen live (write)" on realtime.messages for insert to authenticated
  with check (extension in ('broadcast','presence')
    and (select realtime.topic())='listen:'||(select private.get_my_couple_id())::text
    and private.listen_open((select private.get_my_couple_id())));

create or replace function public.listen_clock()
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then perform private.err('UNAUTHENTICATED'); end if;
  return (extract(epoch from clock_timestamp())*1000)::bigint;
end $$;

create or replace function public.start_listen(p_notify boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_to uuid; v_id uuid; v_by uuid; v_start timestamptz; v_tz text; v_name text; v_created boolean:=false;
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
    if (select count(*) from public.listen_sessions where started_by=uid
        and (started_at at time zone coalesce(v_tz,'UTC'))::date=(now() at time zone coalesce(v_tz,'UTC'))::date)>=20 then
      perform private.err('RATE_LIMITED');
    end if;
    insert into public.listen_sessions(couple_id,started_by) values(v_couple,uid) returning id,started_by,started_at into v_id,v_by,v_start;
    v_created:=true;
  end if;
  if coalesce(p_notify,false) and v_created and v_by=uid and not private.is_asleep(v_to) then
    v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
    perform private.notify_user(v_to,'listen_invite',v_name,v_name||' opened your listening room. Join them?',
      jsonb_build_object('couple_id',v_couple,'session_id',v_id,'kind','listen_invite'),'listen:'||v_couple::text);
  end if;
  return jsonb_build_object('session_id',v_id,'started_by',v_by,'started_at',v_start,'server_ms',(extract(epoch from clock_timestamp())*1000)::bigint);
end $$;

create or replace function public.end_listen(p_session_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_to uuid; s public.listen_sessions; v_plays jsonb;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  select * into s from public.listen_sessions where id=p_session_id and couple_id=v_couple for update;
  if not found then perform private.err('LISTEN_NOT_OPEN'); end if;
  if s.ended_at is null then
    update public.listen_sessions set ended_at=now() where id=s.id returning * into s;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('video_id',p.video_id,'title',p.title,'thumb',p.thumb,'note',p.note,'added_by',p.added_by,'outcome',p.outcome)
    order by p.played_at,p.id),'[]'::jsonb) into v_plays from public.listen_plays p where p.session_id=s.id;
  perform private.broadcast(v_couple,'listen_ended',jsonb_build_object('session_id',s.id,'started_at',s.started_at,'ended_at',s.ended_at,'plays',v_plays));
  return jsonb_build_object('session_id',s.id,'started_at',s.started_at,'ended_at',s.ended_at,'plays',v_plays);
end $$;

create or replace function public.queue_add(p_client_id uuid,p_video_id text,p_title text,p_thumb text,p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_to uuid; v_next uuid; v_title text:=nullif(btrim(p_title),''); v_note text:=nullif(btrim(p_note),''); v_n int; v_tz text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('listen-queue:'||v_couple::text,0));
  if p_client_id is null or p_video_id is null or p_video_id !~ '^[A-Za-z0-9_-]{11}$'
    or v_title is null or char_length(v_title)>200
    or (p_thumb is not null and (char_length(p_thumb)>500 or p_thumb !~ '^https://i[0-9]?\.ytimg\.com/'))
    or (v_note is not null and (char_length(v_note)>80 or v_note ~ '[\r\n]')) then perform private.err('INVALID_ARGS'); end if;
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
  insert into private.listen_queue_adds(user_id) values(uid);
  insert into public.listen_queue(id,couple_id,added_by,video_id,title,thumb,note,position)
    values(p_client_id,v_couple,uid,p_video_id,v_title,p_thumb,v_note,v_n+1);
  update public.listen_rooms set next_pick=v_to,updated_at=now() where couple_id=v_couple;
  perform private.broadcast(v_couple,'listen_queue',jsonb_build_object('couple_id',v_couple));
  return p_client_id;
end $$;

create or replace function public.queue_remove(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_to uuid; v_pos int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('listen-queue:'||v_couple::text,0));
  if not exists(select 1 from public.listen_queue where id=p_id and couple_id=v_couple and added_by=uid) then perform private.err('INVALID_ARGS'); end if;
  delete from public.listen_queue where id=p_id and couple_id=v_couple;
  update public.listen_queue set position=position+1000 where couple_id=v_couple;
  with ranked as (select id,row_number() over(order by position asc,id) as n from public.listen_queue where couple_id=v_couple)
    update public.listen_queue q set position=r.n from ranked r where q.id=r.id;
  perform private.broadcast(v_couple,'listen_queue',jsonb_build_object('couple_id',v_couple));
end $$;

create or replace function public.queue_move(p_id uuid,p_to int)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_partner uuid; v_pos int; v_target int; v_n int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_partner from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('listen-queue:'||v_couple::text,0));
  select position into v_pos from public.listen_queue where id=p_id and couple_id=v_couple;
  if not found then perform private.err('INVALID_ARGS'); end if;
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
declare uid uuid:=(select auth.uid()); v_couple uuid; v_to uuid; v_next uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  insert into public.listen_rooms(couple_id) values(v_couple) on conflict do nothing;
  select next_pick into v_next from public.listen_rooms where couple_id=v_couple for update;
  v_next:=case when v_next=v_to then uid else v_to end;
  update public.listen_rooms set next_pick=v_next,updated_at=now() where couple_id=v_couple;
  perform private.broadcast(v_couple,'listen_queue',jsonb_build_object('couple_id',v_couple,'next_pick',v_next));
  return v_next;
end $$;

create or replace function public.listen_mark(p_session_id uuid,p_queue_id uuid,p_outcome text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_to uuid; s public.listen_sessions; q public.listen_queue;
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
  insert into public.listen_plays(session_id,couple_id,queue_id,video_id,title,thumb,note,added_by,outcome)
    values(s.id,v_couple,q.id,q.video_id,q.title,q.thumb,q.note,q.added_by,p_outcome) on conflict(session_id,queue_id) do nothing;
  delete from public.listen_queue where id=q.id and couple_id=v_couple;
  update public.listen_queue set position=position+1000 where couple_id=v_couple;
  with ranked as (select id,row_number() over(order by position asc,id) n from public.listen_queue where couple_id=v_couple)
    update public.listen_queue q2 set position=r.n from ranked r where q2.id=r.id;
  perform private.broadcast(v_couple,'listen_queue',jsonb_build_object('couple_id',v_couple));
end $$;

create or replace function public.listen_heart(p_session_id uuid,p_video_id text,p_position_ms int)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_to uuid; s public.listen_sessions;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform private.require_pro(v_couple,'listen_hearts');
  if p_position_ms is null or p_position_ms not between 0 and 86400000 or p_video_id is null or p_video_id !~ '^[A-Za-z0-9_-]{11}$' then perform private.err('INVALID_ARGS'); end if;
  select * into s from public.listen_sessions where id=p_session_id and couple_id=v_couple and ended_at is null and started_at>now()-interval '2 hours';
  if not found then perform private.err('LISTEN_NOT_OPEN'); end if;
  perform pg_advisory_xact_lock(hashtextextended('listen-heart:'||p_session_id::text||':'||uid::text,0));
  if (select count(*) from public.listen_hearts where session_id=s.id and user_id=uid)>=300 then perform private.err('RATE_LIMITED'); end if;
  insert into public.listen_hearts(session_id,couple_id,video_id,user_id,position_ms) values(s.id,v_couple,p_video_id,uid,p_position_ms);
end $$;

create or replace function public.save_listen_to_soundtrack(p_session_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_to uuid; s public.listen_sessions; v_count int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform private.require_pro(v_couple,'listen_save');
  select * into s from public.listen_sessions where id=p_session_id and couple_id=v_couple for update;
  if not found then perform private.err('LISTEN_NOT_OPEN'); end if;
  if s.saved_at is not null then return 0; end if;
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
declare uid uuid:=(select auth.uid()); v_couple uuid; v_to uuid; v_rows jsonb;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform private.require_pro(v_couple,'listen_history');
  select coalesce(jsonb_agg(x.item order by x.ended_at desc),'[]'::jsonb) into v_rows from (
    select s.ended_at,jsonb_build_object('session_id',s.id,'started_at',s.started_at,'ended_at',s.ended_at,'plays',
      coalesce((select jsonb_agg(jsonb_build_object('video_id',p.video_id,'title',p.title,'thumb',p.thumb,'note',p.note,'added_by',p.added_by,'outcome',p.outcome,
        'hearts',(select count(*)::int from public.listen_hearts h where h.session_id=p.session_id and h.video_id=p.video_id)) order by p.played_at,p.id)
        from public.listen_plays p where p.session_id=s.id),'[]'::jsonb)) item
    from public.listen_sessions s where s.couple_id=v_couple and s.ended_at is not null and (p_before is null or s.ended_at<p_before)
    order by s.ended_at desc limit greatest(1,least(coalesce(p_limit,20),50))
  ) x;
  return v_rows;
end $$;

create or replace function public.set_listen_date(p_weekday int,p_local_time time)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_to uuid; v_tz text; v_free boolean:=false; v_row public.listen_dates;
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
  insert into public.listen_dates(couple_id,weekday,local_time,tz_owner,created_by,free,active,next_at)
    values(v_couple,p_weekday,p_local_time,uid,uid,v_free,true,private.listen_next_at(p_weekday,p_local_time,coalesce(v_tz,'UTC'),now()))
    on conflict(couple_id) do update set weekday=excluded.weekday,local_time=excluded.local_time,tz_owner=excluded.tz_owner,
      created_by=excluded.created_by,free=excluded.free,active=true,next_at=excluded.next_at,last_reminded_at=null
    returning * into v_row;
  return to_jsonb(v_row);
end $$;

create or replace function public.clear_listen_date()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_to uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  delete from public.listen_dates where couple_id=v_couple;
end $$;

create or replace function public.listen_jam(p_url text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_to uuid; v_name text; v_url text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  v_url:=nullif(btrim(p_url),'');
  if v_url is null or char_length(v_url)>300 or (v_url !~ '^https://open\.spotify\.com/(socialsession|jam)/[A-Za-z0-9]+' and v_url !~ '^https://spotify\.link/[A-Za-z0-9]+$') then perform private.err('INVALID_ARGS'); end if;
  perform pg_advisory_xact_lock(hashtextextended('listen-jam:'||uid::text,0));
  if (select count(*) from private.listen_jam_attempts where user_id=uid and created_at>now()-interval '24 hours')>=10 then perform private.err('RATE_LIMITED'); end if;
  insert into private.listen_jam_attempts(user_id) values(uid);
  v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
  perform private.notify_user(v_to,'listen_jam',v_name,v_name||' started a Spotify Jam. Tap to join.',
    jsonb_build_object('couple_id',v_couple,'kind','listen_jam','url',v_url),'listen_jam:'||v_couple::text);
end $$;

create or replace function private.enqueue_listen_dates()
returns void language plpgsql security definer set search_path = '' as $$
declare d public.listen_dates; m record; v_zone text; v_time text; v_premium boolean;
begin
  for d in select * from public.listen_dates where active and next_at-interval '10 minutes'<=now()
    and (last_reminded_at is null or last_reminded_at<next_at-interval '10 minutes') for update skip locked
  loop
    select private.is_couple_premium(d.couple_id) into v_premium;
    if not v_premium and not d.free then
      -- Pro lapsed: move the date on quietly, so a later renewal does not fire a stale reminder.
      update public.listen_dates set next_at=private.listen_next_at(d.weekday,d.local_time,
          coalesce((select timezone from public.profiles where id=d.tz_owner),'UTC'),greatest(d.next_at,now())+interval '1 minute')
        where couple_id=d.couple_id;
      continue;
    end if;
    for m in select cm.user_id from public.couple_members cm where cm.couple_id=d.couple_id and cm.left_at is null order by cm.user_id
    loop
      select coalesce(p.timezone,'UTC') into v_zone from public.profiles p where p.id=m.user_id;
      v_time:=lower(to_char(d.next_at at time zone coalesce(v_zone,'UTC'),'FMHH12:MI am'));
      perform private.notify_user(m.user_id,'listen_date','Listening date','In 10 minutes, at '||v_time||'. Start your call, then open the room.',
        jsonb_build_object('couple_id',d.couple_id,'kind','listen_date'),'listen_date:'||d.couple_id::text);
    end loop;
    update public.listen_dates set last_reminded_at=now(),
      next_at=private.listen_next_at(d.weekday,d.local_time,coalesce((select timezone from public.profiles where id=d.tz_owner),'UTC'),greatest(d.next_at,now())+interval '1 minute'),
      active=case when d.free then false else active end where couple_id=d.couple_id;
  end loop;
end $$;

do $$
begin
  if to_regnamespace('cron') is null then raise notice 'pg_cron not installed; skipping listen-dates'; return; end if;
  perform cron.schedule('listen-dates','*/5 * * * *',$c$select private.enqueue_listen_dates()$c$);
exception when others then raise notice 'cron scheduling skipped: %',sqlerrm;
end $$;

revoke all on function private.listen_open(uuid),private.listen_next_at(int,time,text,timestamptz),private.enqueue_listen_dates() from public,anon,authenticated;
grant execute on function private.listen_open(uuid) to authenticated;
revoke all on function public.listen_clock(),public.start_listen(boolean),public.end_listen(uuid),public.queue_add(uuid,text,text,text,text),
  public.queue_remove(uuid),public.queue_move(uuid,int),public.listen_pass_pick(),public.listen_mark(uuid,uuid,text),public.listen_heart(uuid,text,int),
  public.save_listen_to_soundtrack(uuid),public.listen_history(int,timestamptz),public.set_listen_date(int,time),public.clear_listen_date(),public.listen_jam(text) from public,anon;
grant execute on function public.listen_clock(),public.start_listen(boolean),public.end_listen(uuid),public.queue_add(uuid,text,text,text,text),
  public.queue_remove(uuid),public.queue_move(uuid,int),public.listen_pass_pick(),public.listen_mark(uuid,uuid,text),public.listen_heart(uuid,text,int),
  public.save_listen_to_soundtrack(uuid),public.listen_history(int,timestamptz),public.set_listen_date(int,time),public.clear_listen_date(),public.listen_jam(text) to authenticated;
