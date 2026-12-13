-- QA-P2-106: a listen session row opens when the room opens, before anyone plays.
-- Record when music actually began (first shared start), count minutes from then,
-- and leave sessions where nothing played out of history.

alter table public.listen_sessions add column if not exists began_at timestamptz;

-- Called by the app at the first synced start. Idempotent: keeps the first time.
create or replace function public.listen_began(p_session_id uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_began timestamptz;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  update public.listen_sessions set began_at=coalesce(began_at,now())
    where id=p_session_id and couple_id=v_couple and ended_at is null and started_at>now()-interval '2 hours'
    returning began_at into v_began;
  if not found then perform private.err('LISTEN_NOT_OPEN'); end if;
  return v_began;
end $$;

-- Fallback for app builds that do not call listen_began yet: a played song or a heart
-- proves music played, so mark the session as begun (later than the true start, never earlier).
create or replace function private.listen_mark_began()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name='listen_plays' then
    if new.outcome<>'played' then return new; end if;
  end if;
  update public.listen_sessions set began_at=now() where id=new.session_id and began_at is null;
  return new;
end $$;
drop trigger if exists listen_plays_mark_began on public.listen_plays;
create trigger listen_plays_mark_began after insert on public.listen_plays
  for each row execute function private.listen_mark_began();
drop trigger if exists listen_hearts_mark_began on public.listen_hearts;
create trigger listen_hearts_mark_began after insert on public.listen_hearts
  for each row execute function private.listen_mark_began();

-- Backfill: sessions with a played song began no later than their first play.
update public.listen_sessions s set began_at=p.first_play
  from (select session_id,min(played_at) first_play from public.listen_plays where outcome='played' group by session_id) p
  where p.session_id=s.id and s.began_at is null;

-- end_listen: same as 0042, but the summary's started_at is when music began.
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
    v_summary:=jsonb_build_object('session_id',s.id,'started_at',coalesce(s.began_at,s.started_at),'ended_at',s.ended_at,'plays',v_plays);
    insert into private.listen_end_summaries(session_id,summary) values(s.id,v_summary) on conflict(session_id) do nothing;
    return v_summary;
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

-- listen_history: same as 0043, but minutes start when music began, and sessions
-- where nothing played (never began, no played song) are left out.
create or replace function public.listen_history(p_limit int default 20,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_rows jsonb;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  perform private.require_pro(v_couple,'listen_history');
  select coalesce(jsonb_agg(x.item order by x.effective_ended_at desc,x.id desc),'[]'::jsonb) into v_rows
  from (
    select s.id,private.listen_effective_end(s.ended_at,s.started_at) effective_ended_at,
      jsonb_build_object('session_id',s.id,'started_at',coalesce(s.began_at,s.started_at),
        'ended_at',private.listen_effective_end(s.ended_at,s.started_at),'plays',
        coalesce((select jsonb_agg(jsonb_build_object('video_id',p.video_id,'title',p.title,'thumb',p.thumb,'note',p.note,
          'added_by',p.added_by,'outcome',p.outcome,
          'hearts',(select count(*)::int from public.listen_hearts h where h.session_id=p.session_id and h.video_id=p.video_id))
          order by p.played_at,p.id) from public.listen_plays p where p.session_id=s.id),'[]'::jsonb)) item
    from public.listen_sessions s
    where s.couple_id=v_couple
      and (s.ended_at is not null or s.started_at<=now()-interval '2 hours')
      and s.began_at is not null
      and (p_before is null
        or (p_before_id is null and private.listen_effective_end(s.ended_at,s.started_at)<p_before)
        or (p_before_id is not null
          and (private.listen_effective_end(s.ended_at,s.started_at),s.id)<(p_before,p_before_id)))
    order by private.listen_effective_end(s.ended_at,s.started_at) desc,s.id desc
    limit greatest(1,least(coalesce(p_limit,20),50))
  ) x;
  return v_rows;
end $$;

revoke all on function private.listen_mark_began() from public,anon,authenticated;
revoke all on function public.listen_began(uuid) from public,anon;
grant execute on function public.listen_began(uuid) to authenticated;
