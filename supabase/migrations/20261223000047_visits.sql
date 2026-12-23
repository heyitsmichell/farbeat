-- Phase 3a: visit planner and visit fund. See docs/CONTRACT-visits-3a-2026-12-23.md.
-- Clients get no table access at all: every read and write goes through the RPCs below, so that
-- percent-only amounts and Pro-only history are hidden by the server and not by the app.

-- ---------------------------------------------------------------- outbox kinds (list from 0041 + two)
alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('vibe','vibe_urgent','prompt_answered','date_match','memory_added','digest',
    'entitlement_refresh','visit_live_activity','tap','heartbeat','tuck_in','letter_sent','letter_opened','weather_updated',
    'hug','touch','game_round','voice','call_proposal','doodle','ritual','trial_reminder',
    'song','focus','draw','game','listen_invite','listen_jam','listen_date','visit_planned','fund_milestone'));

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
    when 'visit_live_activity' then 'visit' when 'visit_planned' then 'visit' when 'fund_milestone' then 'visit'
    when 'ritual' then 'rituals' when 'game_round' then 'rituals' when 'date_match' then 'rituals' when 'focus' then 'rituals'
    when 'listen_date' then 'rituals'
    when 'game' then 'games'
    when 'digest' then 'digest'
    else null
  end
$$;

-- ---------------------------------------------------------------- tables
create table public.visits (
  id           uuid primary key,
  couple_id    uuid not null references public.couples (id) on delete cascade,
  arrive_at    timestamptz not null,
  leave_at     timestamptz,
  traveler_id  uuid references auth.users (id) on delete set null,   -- null = both travel
  title        text check (char_length(title) <= 80),
  place_label  text check (char_length(place_label) <= 80),
  place_tz     text,
  travel_note  text check (char_length(travel_note) <= 200),
  status       text not null default 'thinking' check (status in ('thinking','booked','done','cancelled')),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default clock_timestamp(),
  updated_at   timestamptz not null default clock_timestamp(),
  finished_at  timestamptz,
  check (leave_at is null or leave_at > arrive_at)
);
create unique index visits_open_uq on public.visits (couple_id) where status in ('thinking','booked');
create index visits_history_idx on public.visits (couple_id, status, arrive_at desc);

create table public.visit_items (
  id         uuid primary key,
  visit_id   uuid not null references public.visits (id) on delete cascade,
  couple_id  uuid not null references public.couples (id) on delete cascade,
  kind       text not null check (kind in ('idea','pack','shared_pack')),
  owner_id   uuid references auth.users (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  body       text not null check (char_length(body) between 1 and 120),
  day        date check (day is null or kind = 'idea'),
  done       boolean not null default false,
  position   int not null default 0,
  created_at timestamptz not null default clock_timestamp(),
  check ((kind = 'pack') = (owner_id is not null))
);
create index visit_items_visit_idx on public.visit_items (visit_id, kind, position);

create table public.visit_days (
  visit_id uuid not null references public.visits (id) on delete cascade,
  day      date not null,
  kind     text check (kind in ('ordinary','special')),
  note     text check (char_length(note) <= 160),
  primary key (visit_id, day)
);

create table public.visit_funds (
  id                  uuid primary key,
  couple_id           uuid not null references public.couples (id) on delete cascade,
  title               text not null check (char_length(title) between 1 and 80),
  target_minor        bigint not null check (target_minor between 100 and 10000000000),
  currency            text not null check (currency ~ '^[A-Z]{3}$'),
  percent_only_by     uuid references auth.users (id) on delete set null,
  created_by          uuid references auth.users (id) on delete set null,
  created_at          timestamptz not null default clock_timestamp(),
  reached_at          timestamptz,
  reached_notified_at timestamptz,
  closed_at           timestamptz
);
create unique index visit_funds_active_uq on public.visit_funds (couple_id) where closed_at is null;

create table public.visit_fund_entries (
  id           uuid primary key,
  fund_id      uuid not null references public.visit_funds (id) on delete cascade,
  couple_id    uuid not null references public.couples (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  amount_minor bigint not null check (amount_minor between 1 and 10000000000),
  note         text check (char_length(note) <= 80),
  created_at   timestamptz not null default clock_timestamp()
);
create index visit_fund_entries_fund_idx on public.visit_fund_entries (fund_id, created_at desc);

-- RLS with no policies plus no grants: clients cannot touch these at all.
alter table public.visits             enable row level security;
alter table public.visit_items        enable row level security;
alter table public.visit_days         enable row level security;
alter table public.visit_funds        enable row level security;
alter table public.visit_fund_entries enable row level security;
revoke all on public.visits, public.visit_items, public.visit_days, public.visit_funds, public.visit_fund_entries
  from public, anon, authenticated;
grant all on public.visits, public.visit_items, public.visit_days, public.visit_funds, public.visit_fund_entries
  to service_role;

-- per person, per UTC day: caps what one account can write through the RPCs
create table private.visit_write_counts (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  n       int not null,
  primary key (user_id, day)
);
alter table private.visit_write_counts enable row level security;
revoke all on private.visit_write_counts from public, anon, authenticated;

-- ---------------------------------------------------------------- helpers
-- called by the write RPCs only, so the shipped app's couples save can never hit it
create or replace function private.visit_write_guard(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_day date := (now() at time zone 'UTC')::date; v_n int;
begin
  insert into private.visit_write_counts as c (user_id, day, n) values (p_user, v_day, 1)
  on conflict (user_id, day) do update set n = c.n + 1
  returning c.n into v_n;
  if v_n > 1000 then perform private.err('RATE_LIMITED'); end if;
  delete from private.visit_write_counts where user_id = p_user and day < v_day - 2;
end $$;

-- trim, empty -> null; reject over-long text and, for one-line fields, line breaks
create or replace function private.visit_text(p text, p_max int, p_one_line boolean default true)
returns text language plpgsql set search_path = '' as $$
declare v text := nullif(btrim(p, E' \t\r\n'), '');
begin
  if char_length(v) > p_max or (p_one_line and v ~ E'[\r\n]') then perform private.err('INVALID_ARGS'); end if;
  return v;
end $$;

-- the shipped app writes couples.reunion_title directly, so clean without ever raising
create or replace function private.visit_title_from_couple(p text)
returns text language sql immutable set search_path = '' as $$
  select nullif(btrim(left(regexp_replace(coalesce(p, ''), E'[\r\n]+', ' ', 'g'), 80), E' \t'), '')
$$;

-- One lock order for every writer: couples row first, then the advisory lock. The old app already
-- holds the couples row when its trigger runs, so the opposite order could deadlock.
create or replace function private.visit_lock(p_couple uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.couples where id = p_couple for no key update;
  perform pg_advisory_xact_lock(hashtextextended('visit:' || p_couple::text, 0));
end $$;

create or replace function private.visit_local_date(p_at timestamptz, p_tz text)
returns date language sql stable set search_path = '' as $$
  select (p_at at time zone coalesce(p_tz, 'UTC'))::date
$$;

-- with no leave time the end is unknown: allow up to 366 days, so visit_days stays bounded
create or replace function private.visit_has_day(v public.visits, p_day date)
returns boolean language sql stable set search_path = '' as $$
  select p_day >= private.visit_local_date(v.arrive_at, v.place_tz)
     and p_day <= coalesce(private.visit_local_date(v.leave_at, v.place_tz),
                           private.visit_local_date(v.arrive_at, v.place_tz) + 366)
$$;

-- after the dates move, nothing may stay attached to a day outside the visit
create or replace function private.visit_trim_days(p_visit uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.visits;
begin
  select * into v from public.visits where id = p_visit;
  update public.visit_items i set day = null
   where i.visit_id = p_visit and i.day is not null and not private.visit_has_day(v, i.day);
  delete from public.visit_days d where d.visit_id = p_visit and not private.visit_has_day(v, d.day);
end $$;

create or replace function private.visit_ended(v public.visits)
returns boolean language sql stable set search_path = '' as $$
  select coalesce(v.leave_at, v.arrive_at) <= now()
$$;

-- clearing a visit and planning again loses nothing
create or replace function private.visit_carry_over(p_new uuid, p_couple uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old public.visits;
begin
  select * into v_old from public.visits
   where couple_id = p_couple and id <> p_new order by created_at desc limit 1;
  if not found or v_old.status <> 'cancelled' then return; end if;
  update public.visit_items set visit_id = p_new, day = null
   where visit_id = v_old.id and (kind <> 'idea' or not done);
  update public.letters set visit_id = p_new
   where visit_id = v_old.id and unlock_type = 'after_visit' and opened_at is null;
end $$;

create or replace function private.soft_landing_until(p_couple uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select max(leave_at) + interval '3 days' from public.visits
   where couple_id = p_couple and status <> 'cancelled'
     and leave_at <= now() and leave_at > now() - interval '3 days'
$$;

-- ---------------------------------------------------------------- finishing
-- couples is deliberately untouched: clearing next_visit_at would lock 'reunion' letters again.
create or replace function private.finish_visit(p_visit uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_couple uuid;
begin
  update public.visits set status = 'done', finished_at = now(), updated_at = now()
   where id = p_visit and status in ('thinking','booked') returning couple_id into v_couple;
  if v_couple is null then return; end if; -- already finished: safe to repeat
  -- an unfinished fund carries on to the next visit
  update public.visit_funds set closed_at = now()
   where couple_id = v_couple and closed_at is null and reached_at is not null;
  perform private.award_cargo(v_couple, 'postcard', null, 'visit', 'visit:' || p_visit::text);
  perform private.award_cargo(v_couple, 'ticket_stub', null, 'visit', 'visit_ticket:' || p_visit::text);
end $$;

create or replace function private.finish_due_visits()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in
    select v.id from public.visits v join public.couples c on c.id = v.couple_id and c.status = 'active'
     where v.status in ('thinking','booked')
       and (v.leave_at <= now() or (v.leave_at is null and v.arrive_at <= now() - interval '30 days'))
     for update of v skip locked
  loop
    begin
      perform private.finish_visit(r.id);
      n := n + 1;
    exception when others then
      raise warning 'finish_visit % failed: %', r.id, sqlerrm; -- one bad row must not stop the others
    end;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- old app: couples -> visits
create or replace function private.trg_couple_visit_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v public.visits; v_title text; v_new uuid;
begin
  begin
    perform private.visit_lock(new.id);
    v_title := private.visit_title_from_couple(new.reunion_title);
    select * into v from public.visits where couple_id = new.id and status in ('thinking','booked') for update;
    if v.id is not null and v.arrive_at is not distinct from new.next_visit_at then
      -- our own RPC (same title too), or a title-only edit
      if v.title is distinct from v_title then
        update public.visits set title = v_title, updated_at = now() where id = v.id;
        perform private.broadcast(new.id, 'visit_updated', jsonb_build_object('visit_id', v.id));
      end if;
      return null;
    end if;
    if new.next_visit_at is null then
      if v.id is null then return null; end if;
      -- a visit that already happened goes to history; cancelling it would lock its letters
      if private.visit_ended(v) then perform private.finish_visit(v.id);
      else update public.visits set status = 'cancelled', updated_at = now() where id = v.id;
      end if;
      v_new := v.id;
    elsif v.id is not null and not private.visit_ended(v) then
      update public.visits set arrive_at = new.next_visit_at, title = v_title, updated_at = now(),
             leave_at = case when leave_at > new.next_visit_at then leave_at end
       where id = v.id;
      perform private.visit_trim_days(v.id);
      v_new := v.id;
    else
      if v.id is not null then perform private.finish_visit(v.id); end if;
      if new.next_visit_at > now() then
        v_new := gen_random_uuid();
        insert into public.visits (id, couple_id, arrive_at, title, created_by)
        values (v_new, new.id, new.next_visit_at, v_title, (select auth.uid()));
        perform private.visit_carry_over(v_new, new.id);
      else
        v_new := v.id;
      end if;
    end if;
    if v_new is not null then
      perform private.broadcast(new.id, 'visit_updated', jsonb_build_object('visit_id', v_new));
    end if;
  exception when others then
    raise warning 'visit sync failed: %', sqlerrm; -- the old app's save must never be blocked
  end;
  return null;
end $$;

create trigger couples_visit_sync after update on public.couples
  for each row when (new.status = 'active' and (new.next_visit_at is distinct from old.next_visit_at
                      or new.reunion_title is distinct from old.reunion_title))
  execute function private.trg_couple_visit_sync();

-- backfill (direct inserts: nothing is sent)
insert into public.visits (id, couple_id, arrive_at, title)
select gen_random_uuid(), c.id, c.next_visit_at, private.visit_title_from_couple(c.reunion_title)
  from public.couples c
 where c.status = 'active' and c.next_visit_at > now();

-- ---------------------------------------------------------------- RPCs: visits
create or replace function public.upsert_visit(
  p_id uuid, p_arrive_at timestamptz, p_leave_at timestamptz, p_traveler text, p_title text,
  p_place text, p_place_tz text, p_travel_note text, p_status text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; v public.visits; v_open public.visits;
  v_title text; v_place text; v_note text; v_traveler uuid; v_status text; v_new boolean; v_name text;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  v_title := private.visit_text(p_title, 80);
  v_place := private.visit_text(p_place, 80);
  v_note := private.visit_text(p_travel_note, 200, false);
  if p_id is null or p_arrive_at is null
     or coalesce(p_traveler, 'both') not in ('me','partner','both')
     or coalesce(p_status, 'thinking') not in ('thinking','booked')
     or (p_place_tz is not null and not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_place_tz)) then
    perform private.err('INVALID_ARGS');
  end if;
  v_traveler := case p_traveler when 'me' then uid when 'partner' then v_partner end;

  -- lock before reading the status: the finishing cron does not take the couple lock
  select * into v from public.visits where id = p_id and couple_id = v_couple for update;
  v_new := not found;
  if v_new and exists (select 1 from public.visits where id = p_id) then perform private.err('INVALID_ARGS'); end if;
  if not v_new then
    if v.status not in ('thinking','booked') then perform private.err('NOT_FOUND'); end if;
  end if;
  if (v_new or p_arrive_at is distinct from v.arrive_at)
     and not (p_arrive_at > now() - interval '1 day' and p_arrive_at <= now() + interval '10 years') then
    perform private.err('INVALID_ARGS');
  end if;
  if p_leave_at is not null and not (p_leave_at > p_arrive_at and p_leave_at <= p_arrive_at + interval '366 days') then
    perform private.err('INVALID_ARGS');
  end if;
  v_status := coalesce(p_status, v.status, 'thinking');

  if v_new then
    select * into v_open from public.visits where couple_id = v_couple and status in ('thinking','booked') for update;
    if found then
      if not private.visit_ended(v_open) then perform private.err('VISIT_EXISTS'); end if;
      perform private.finish_visit(v_open.id);
    end if;
    insert into public.visits (id, couple_id, arrive_at, leave_at, traveler_id, title, place_label, place_tz,
                               travel_note, status, created_by)
    values (p_id, v_couple, p_arrive_at, p_leave_at, v_traveler, v_title, v_place, p_place_tz, v_note, v_status, uid);
    perform private.visit_carry_over(p_id, v_couple);
  elsif (v.arrive_at, v.leave_at, v.traveler_id, v.title, v.place_label, v.place_tz, v.travel_note, v.status)
        is distinct from (p_arrive_at, p_leave_at, v_traveler, v_title, v_place, p_place_tz, v_note, v_status) then
    update public.visits set arrive_at = p_arrive_at, leave_at = p_leave_at, traveler_id = v_traveler,
           title = v_title, place_label = v_place, place_tz = p_place_tz, travel_note = v_note,
           status = v_status, updated_at = now()
     where id = p_id;
    perform private.visit_trim_days(p_id);
  else
    return to_jsonb(v); -- replay: no second effect
  end if;

  -- visits first, then couples: the sync trigger then sees a matching visit and does nothing
  update public.couples set next_visit_at = p_arrive_at, reunion_title = v_title
   where id = v_couple and (next_visit_at is distinct from p_arrive_at or reunion_title is distinct from v_title);
  perform private.broadcast(v_couple, 'visit_updated', jsonb_build_object('visit_id', p_id));
  -- at most 10 of these pushes a day; the save itself always goes through
  if (v_new or p_arrive_at is distinct from v.arrive_at)
     and (select count(*) from public.notification_outbox o where o.recipient_id = v_partner
            and o.kind = 'visit_planned' and o.created_at > now() - interval '24 hours') < 10 then
    v_name := private.display_name_of(uid);
    perform private.notify_user(v_partner, 'visit_planned', v_name,
      v_name || case when v_new then ' planned your next visit' else ' changed your next visit' end,
      jsonb_build_object('couple_id', v_couple, 'visit_id', p_id), 'visit');
  end if;
  select * into v from public.visits where id = p_id;
  return to_jsonb(v);
end $$;

create or replace function public.cancel_visit(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v public.visits;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  select * into v from public.visits where id = p_id and couple_id = v_couple for update;
  if not found or v.status = 'done' then perform private.err('NOT_FOUND'); end if;
  if v.status = 'cancelled' then return; end if; -- replay must not clear a newer date
  update public.visits set status = 'cancelled', updated_at = now() where id = p_id;
  update public.couples set next_visit_at = null, reunion_title = null where id = v_couple;
  perform private.broadcast(v_couple, 'visit_updated', jsonb_build_object('visit_id', p_id));
end $$;

create or replace function public.get_visit()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v public.visits; v_last public.visits;
begin
  select o_couple into v_couple from private.require_pair(uid);
  select * into v from public.visits where couple_id = v_couple and status in ('thinking','booked');
  select * into v_last from public.visits where couple_id = v_couple and status = 'done'
   order by arrive_at desc limit 1;
  return jsonb_build_object(
    'visit', case when v.id is not null then to_jsonb(v) end,
    -- a partner's private packing list never leaves the server
    'items', coalesce((select jsonb_agg(to_jsonb(i) order by i.position, i.created_at) from public.visit_items i
                        where i.visit_id = v.id and (i.kind <> 'pack' or i.owner_id = uid)), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(to_jsonb(d) order by d.day) from public.visit_days d
                       where d.visit_id = v.id), '[]'::jsonb),
    'last_visit', case when v_last.id is not null then to_jsonb(v_last) end,
    'soft_landing_until', private.soft_landing_until(v_couple));
end $$;

create or replace function public.get_visit_history()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_limit int; v_total int; v_rows jsonb;
begin
  select o_couple into v_couple from private.require_pair(uid);
  v_limit := case when private.is_couple_premium(v_couple) then 200 else 1 end;
  select count(*) into v_total from public.visits where couple_id = v_couple and status = 'done';
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', v.id, 'title', v.title, 'place', v.place_label, 'arrive', v.arrive_at, 'leave', v.leave_at,
           'nights', private.visit_local_date(v.leave_at, v.place_tz) - private.visit_local_date(v.arrive_at, v.place_tz),
           'ideas_done', (select count(*) from public.visit_items i where i.visit_id = v.id and i.kind = 'idea' and i.done),
           -- deleted memories are hard deleted, so every remaining row counts
           'memories', (select count(*) from public.memories m where m.couple_id = v_couple
                         and m.created_at between v.arrive_at and coalesce(v.leave_at, v.finished_at, now()))
         ) order by v.arrive_at desc), '[]'::jsonb) into v_rows
    from (select * from public.visits where couple_id = v_couple and status = 'done'
           order by arrive_at desc limit v_limit) v;
  return jsonb_build_object('visits', v_rows, 'older_count', greatest(v_total - v_limit, 0));
end $$;

-- ---------------------------------------------------------------- RPCs: items and days
-- the caller's view of one item; a partner's private item looks like it does not exist
create or replace function private.visit_item_for(p_id uuid, p_couple uuid, p_user uuid)
returns public.visit_items language plpgsql security definer set search_path = '' as $$
declare i public.visit_items;
begin
  select * into i from public.visit_items
   where id = p_id and couple_id = p_couple and (kind <> 'pack' or owner_id = p_user) for update;
  if not found then perform private.err('NOT_FOUND'); end if;
  return i;
end $$;

-- private packing items are never announced
create or replace function private.visit_item_changed(i public.visit_items)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if i.kind <> 'pack' then
    perform private.broadcast(i.couple_id, 'visit_updated', jsonb_build_object('visit_id', i.visit_id, 'item_id', i.id));
  end if;
end $$;

create or replace function public.visit_item_add(p_id uuid, p_visit_id uuid, p_kind text, p_body text, p_day date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; i public.visit_items; v public.visits;
  v_body text; v_owner uuid; v_n int; v_pos int;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  if p_id is null then perform private.err('INVALID_ARGS'); end if;
  select * into i from public.visit_items where id = p_id;
  if found then
    if i.couple_id <> v_couple then perform private.err('INVALID_ARGS'); end if;
    return to_jsonb(private.visit_item_for(p_id, v_couple, uid));
  end if;
  v_body := private.visit_text(p_body, 120);
  if p_kind is null or p_kind not in ('idea','pack','shared_pack') or v_body is null
     or (p_day is not null and p_kind <> 'idea') then
    perform private.err('INVALID_ARGS');
  end if;
  select * into v from public.visits
   where id = p_visit_id and couple_id = v_couple and status in ('thinking','booked') for update;
  if not found then perform private.err('NOT_FOUND'); end if;
  if p_kind <> 'idea' or p_day is not null then perform private.require_pro(v_couple, 'visit_plan'); end if;
  if p_day is not null and not private.visit_has_day(v, p_day) then perform private.err('INVALID_ARGS'); end if;
  v_owner := case when p_kind = 'pack' then uid end;
  select count(*), least(coalesce(max(position), 0) + 1, 1000000) into v_n, v_pos from public.visit_items
   where visit_id = v.id and kind = p_kind and owner_id is not distinct from v_owner;
  if v_n >= (case when p_kind = 'idea' then 500 else 100 end) then perform private.err('LIMIT_REACHED'); end if;
  insert into public.visit_items (id, visit_id, couple_id, kind, owner_id, created_by, body, day, position)
  values (p_id, v.id, v_couple, p_kind, v_owner, uid, v_body, p_day, v_pos) returning * into i;
  perform private.visit_item_changed(i);
  return to_jsonb(i);
end $$;

create or replace function public.visit_item_toggle(p_id uuid, p_done boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; i public.visit_items;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  i := private.visit_item_for(p_id, v_couple, uid);
  if p_done is null then perform private.err('INVALID_ARGS'); end if;
  if i.done = p_done then return; end if;
  update public.visit_items set done = p_done where id = p_id;
  perform private.visit_item_changed(i);
end $$;

create or replace function public.visit_item_remove(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; i public.visit_items;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  i := private.visit_item_for(p_id, v_couple, uid);
  delete from public.visit_items where id = p_id;
  perform private.visit_item_changed(i);
end $$;

create or replace function public.visit_item_move(p_id uuid, p_day date, p_position int)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; i public.visit_items; v public.visits; v_visit uuid;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  -- lock order is visit then item: find the visit unlocked, lock it, then lock and re-check the item
  select visit_id into v_visit from public.visit_items
   where id = p_id and couple_id = v_couple and (kind <> 'pack' or owner_id = uid);
  select * into v from public.visits where id = v_visit for update;
  i := private.visit_item_for(p_id, v_couple, uid);
  if p_position not between 0 and 1000000 then perform private.err('INVALID_ARGS'); end if;
  -- only a new day needs Pro: clearing it, or reordering within it, stays free
  if p_day is not null and p_day is distinct from i.day then
    if i.kind <> 'idea' then perform private.err('INVALID_ARGS'); end if;
    perform private.require_pro(v_couple, 'visit_plan');
    if not private.visit_has_day(v, p_day) then perform private.err('INVALID_ARGS'); end if;
  end if;
  if i.day is not distinct from p_day and i.position = coalesce(p_position, i.position) then return; end if;
  update public.visit_items set day = p_day, position = coalesce(p_position, position) where id = p_id;
  perform private.visit_item_changed(i);
end $$;

create or replace function public.visit_day_set(p_visit_id uuid, p_day date, p_kind text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v public.visits; v_note text;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  select * into v from public.visits where id = p_visit_id and couple_id = v_couple and status <> 'cancelled' for update;
  if not found then perform private.err('NOT_FOUND'); end if;
  perform private.require_pro(v_couple, 'visit_plan');
  v_note := private.visit_text(p_note, 160, false);
  if p_day is null or (p_kind is not null and p_kind not in ('ordinary','special'))
     or not private.visit_has_day(v, p_day) then
    perform private.err('INVALID_ARGS');
  end if;
  if p_kind is null and v_note is null then
    delete from public.visit_days where visit_id = v.id and day = p_day;
  else
    insert into public.visit_days (visit_id, day, kind, note) values (v.id, p_day, p_kind, v_note)
    on conflict (visit_id, day) do update set kind = excluded.kind, note = excluded.note;
  end if;
  perform private.broadcast(v_couple, 'visit_updated', jsonb_build_object('visit_id', v.id));
end $$;

-- ---------------------------------------------------------------- RPCs: fund
-- The only place a fund is turned into JSON, so no path can leak an amount.
create or replace function private.fund_view(p_couple uuid, p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare f public.visit_funds; v_total numeric; v_hide boolean;
begin
  select * into f from public.visit_funds where couple_id = p_couple and closed_at is null;
  if not found then return jsonb_build_object('fund', null, 'entries', '[]'::jsonb); end if;
  select coalesce(sum(amount_minor), 0) into v_total from public.visit_fund_entries where fund_id = f.id;
  v_hide := f.percent_only_by is not null;
  return jsonb_build_object(
    'fund', jsonb_build_object(
      'id', f.id, 'title', f.title, 'currency', f.currency,
      'percent', least(floor(v_total * 100 / f.target_minor), 100)::int,
      'percent_only', v_hide,
      'can_show_amounts', not v_hide or f.percent_only_by = p_user,
      'reached_at', f.reached_at,
      'target_minor', case when not v_hide then f.target_minor end,
      'total_minor', case when not v_hide then v_total end),
    'entries', coalesce((select jsonb_agg(jsonb_build_object(
        'id', e.id, 'user_id', e.user_id, 'created_at', e.created_at, 'note', e.note,
        'amount_minor', case when not v_hide then e.amount_minor end,
        'can_undo', e.user_id = p_user and e.created_at > now() - interval '24 hours') order by e.created_at desc)
      from (select * from public.visit_fund_entries where fund_id = f.id order by created_at desc limit 200) e),
      '[]'::jsonb));
end $$;

-- recalculate "reached"; the milestone push goes out once per fund, ever
create or replace function private.fund_recheck(p_fund uuid, p_actor uuid, p_partner uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.visit_funds; v_total numeric;
begin
  select * into f from public.visit_funds where id = p_fund for update;
  select coalesce(sum(amount_minor), 0) into v_total from public.visit_fund_entries where fund_id = p_fund;
  if v_total < f.target_minor then
    update public.visit_funds set reached_at = null where id = p_fund and reached_at is not null;
    return;
  end if;
  update public.visit_funds set reached_at = coalesce(reached_at, now()),
         reached_notified_at = coalesce(reached_notified_at, now())
   where id = p_fund;
  if f.reached_notified_at is null then
    perform private.notify_user(p_partner, 'fund_milestone', private.display_name_of(p_actor),
      'You two reached your visit fund',
      jsonb_build_object('couple_id', f.couple_id, 'fund_id', f.id), 'fund');
  end if;
end $$;

create or replace function public.set_fund(
  p_id uuid, p_title text, p_target_minor bigint, p_currency text, p_percent_only boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; f public.visit_funds; v_same public.visit_funds;
  v_title text; v_by uuid;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  v_title := private.visit_text(p_title, 80);
  if p_id is null or p_target_minor not between 100 and 10000000000 or p_currency !~ '^[A-Z]{3}$' then
    perform private.err('INVALID_ARGS');
  end if;
  select * into v_same from public.visit_funds where id = p_id;
  if v_same.id is not null and v_same.couple_id <> v_couple then perform private.err('INVALID_ARGS'); end if;
  select * into f from public.visit_funds where couple_id = v_couple and closed_at is null for update;
  if f.id is null then
    if v_same.id is not null then perform private.err('NOT_FOUND'); end if; -- that fund is closed
    if v_title is null or p_target_minor is null or p_currency is null then perform private.err('INVALID_ARGS'); end if;
    insert into public.visit_funds (id, couple_id, title, target_minor, currency, percent_only_by, created_by)
    values (p_id, v_couple, v_title, p_target_minor, p_currency,
            case when p_percent_only then uid end, uid)
    returning * into f;
  else
    if f.id <> p_id then perform private.err('FUND_EXISTS'); end if; -- edit only by the fund's own id
    if p_currency is distinct from f.currency and p_currency is not null
       and exists (select 1 from public.visit_fund_entries where fund_id = f.id) then
      perform private.err('CURRENCY_LOCKED');
    end if;
    -- only the person who hid the amounts can show them again
    if p_percent_only is false and f.percent_only_by is not null and f.percent_only_by <> uid then
      perform private.err('PERCENT_ONLY_LOCKED');
    end if;
    -- moving the target and watching the percent would reveal the hidden total
    if f.percent_only_by is not null and f.percent_only_by <> uid
       and p_target_minor is distinct from f.target_minor and p_target_minor is not null then
      perform private.err('PERCENT_ONLY_LOCKED');
    end if;
    v_by := case when p_percent_only is null then f.percent_only_by
                 when p_percent_only then coalesce(f.percent_only_by, uid) end;
    update public.visit_funds set title = coalesce(v_title, title),
           target_minor = coalesce(p_target_minor, target_minor),
           currency = coalesce(p_currency, currency), percent_only_by = v_by
     where id = f.id;
  end if;
  perform private.fund_recheck(f.id, uid, v_partner);
  perform private.broadcast(v_couple, 'fund_updated', jsonb_build_object('fund_id', f.id));
  return private.fund_view(v_couple, uid);
end $$;

create or replace function public.get_fund()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid;
begin
  select o_couple into v_couple from private.require_pair(uid);
  return private.fund_view(v_couple, uid);
end $$;

create or replace function public.fund_add(p_id uuid, p_amount_minor bigint, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; v_fund uuid; v_note text; v_other uuid;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  if p_id is null then perform private.err('INVALID_ARGS'); end if;
  select couple_id into v_other from public.visit_fund_entries where id = p_id;
  if found then
    if v_other <> v_couple then perform private.err('INVALID_ARGS'); end if;
    return private.fund_view(v_couple, uid);
  end if;
  v_note := private.visit_text(p_note, 80);
  if p_amount_minor is null or p_amount_minor not between 1 and 10000000000 then perform private.err('INVALID_ARGS'); end if;
  select id into v_fund from public.visit_funds where couple_id = v_couple and closed_at is null for update;
  if v_fund is null then perform private.err('NO_FUND'); end if;
  if (select count(*) from public.visit_fund_entries
       where couple_id = v_couple and user_id = uid and created_at > now() - interval '24 hours') >= 50 then
    perform private.err('RATE_LIMITED');
  end if;
  insert into public.visit_fund_entries (id, fund_id, couple_id, user_id, amount_minor, note)
  values (p_id, v_fund, v_couple, uid, p_amount_minor, v_note);
  perform private.fund_recheck(v_fund, uid, v_partner);
  perform private.broadcast(v_couple, 'fund_updated', jsonb_build_object('fund_id', v_fund, 'entry_id', p_id));
  return private.fund_view(v_couple, uid);
end $$;

create or replace function public.fund_undo(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; e public.visit_fund_entries;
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
  delete from public.visit_fund_entries where id = p_id;
  perform private.fund_recheck(e.fund_id, uid, v_partner);
  perform private.broadcast(v_couple, 'fund_updated', jsonb_build_object('fund_id', e.fund_id, 'entry_id', p_id));
  return private.fund_view(v_couple, uid);
end $$;

-- ---------------------------------------------------------------- letters: after_visit
alter table public.letters drop constraint if exists letters_unlock_type_check;
alter table public.letters add constraint letters_unlock_type_check
  check (unlock_type in ('date','feeling','reunion','after_visit'));
alter table public.letters add column visit_id uuid references public.visits (id) on delete set null;
create index letters_visit_idx on public.letters (visit_id) where visit_id is not null;

-- the server picks the visit; the client's value is ignored. Pro gate stays in the letters_insert policy.
create or replace function private.trg_letter_visit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.visit_id := null;
  if new.unlock_type <> 'after_visit' then return new; end if;
  -- this runs before RLS: do not reveal anything about another couple, RLS rejects that row anyway
  if (select auth.uid()) is not null
     and new.couple_id is distinct from private.active_couple_of((select auth.uid())) then
    return new;
  end if;
  select id into new.visit_id from public.visits
   where couple_id = new.couple_id and status in ('thinking','booked') and leave_at is not null;
  if new.visit_id is null then perform private.err('NO_VISIT'); end if;
  return new;
end $$;
create trigger letters_before_insert_visit before insert on public.letters
  for each row execute function private.trg_letter_visit();

-- from 0027, plus the after_visit copy
create or replace function private.trg_letter_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text; v_tz text; v_body text;
begin
  perform private.broadcast(new.couple_id, 'letter_sent', jsonb_build_object(
    'letter_id', new.id, 'author_id', new.author_id, 'title', new.title));
  select coalesce(display_name, 'Your partner') into v_name from public.profiles where id = new.author_id;
  select anchor_timezone into v_tz from public.couples where id = new.couple_id;
  v_body := case new.unlock_type
    when 'date' then v_name || ' sealed a letter for ' || to_char(new.unlock_at at time zone coalesce(v_tz, 'UTC'), 'FMDD Mon') || ' 💌'
    when 'reunion' then v_name || ' sealed a letter for when you''re together 💌'
    when 'after_visit' then v_name || ' sealed a letter for after goodbye 💌'
    else v_name || ' left you a letter 💌'
  end;
  perform private.notify_user(new.recipient_id, 'letter_sent', v_name, v_body,
    jsonb_build_object('couple_id', new.couple_id, 'letter_id', new.id), 'letter');
  return new;
end $$;
revoke all on function private.trg_letter_after_insert() from public, anon, authenticated;

-- from 0017, plus the after_visit branch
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
    -- a letter whose visit is gone must never be locked forever
    when 'after_visit' then l.visit_id is null or exists (select 1 from public.visits v where v.id = l.visit_id
             and (v.status = 'done' or (v.leave_at <= now() and v.status <> 'cancelled')))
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
revoke all on function public.open_letter(uuid) from public, anon;
grant execute on function public.open_letter(uuid) to authenticated;

-- ---------------------------------------------------------------- soft landing
-- from 0045; the only change is the soft-landing block before the do-not-wake lookup
create or replace function private.notify_user(
  p_recipient uuid, p_kind text, p_title text, p_body text, p_data jsonb,
  p_collapse text default null, p_urgent boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare v_asleep boolean; v_dnw boolean; v_digest_at timestamptz; v_couple uuid; v_from uuid; v_name text;
  v_title text := p_title; v_game_id text;
begin
  if p_kind = 'game' then
    v_game_id := p_data ->> 'game_id';
    -- separate if: the cast must only run once the text is known to be a uuid
    if v_game_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select coalesce(case g.kind
               when 'draw_guess' then 'Draw & guess'
               when 'ladder' then 'Daily ladder'
               when 'remember' then 'Remember us?'
               when 'twenty' then '20 questions'
               when 'hunt' then 'Scavenger hunt'
               when 'story' then 'Story chain'
             end, p_title)
        into v_title from public.games g where g.id = v_game_id::uuid;
      if not found then v_title := p_title; end if; -- select into nulls the target on no row
    end if;
  end if;
  -- soft landing: for 3 days after goodbye a new game invite (game made in this transaction) arrives
  -- silently, with no digest; turns in a running game are unaffected
  if p_kind = 'game' and p_data ->> 'game_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if exists (select 1 from public.games g where g.id = (p_data ->> 'game_id')::uuid
                 and g.created_at = now() and private.soft_landing_until(g.couple_id) is not null) then
      insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
      values (p_recipient, p_kind, p_data, true, p_collapse);
      return;
    end if;
  end if;
  select do_not_wake into v_dnw from public.profiles where id = p_recipient;
  if exists (select 1 from public.user_prefs up where up.user_id = p_recipient and up.prefs -> 'urgent_breaks_quiet' = 'false'::jsonb) then
    v_dnw := true; -- urgent pushes no longer break quiet hours
  end if;
  v_asleep := private.is_asleep(p_recipient);
  if not v_asleep or (p_urgent and not coalesce(v_dnw, false)) then
    insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key)
    values (p_recipient, p_kind, v_title, p_body, p_data, false, p_collapse);
  else
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    values (p_recipient, p_kind, p_data, true, p_collapse);
    v_digest_at := private.next_sleep_end(p_recipient);
    if not exists (select 1 from public.notification_outbox
                   where recipient_id = p_recipient and kind = 'digest' and sent_at is null
                     and deliver_after = v_digest_at) then
      v_couple := private.active_couple_of(p_recipient);
      v_from := case when v_couple is null then null else private.partner_of(v_couple, p_recipient) end;
      select nullif(btrim(display_name), '') into v_name from public.profiles where id = v_from;
      insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key, deliver_after)
      values (p_recipient, 'digest', 'Good morning',
              coalesce(v_name, 'Your partner') || ' left you something while you slept 💌',
              jsonb_build_object('digest', true), false, 'digest', v_digest_at);
    end if;
  end if;
end
$$;

-- ---------------------------------------------------------------- account deletion (from 0017, plus two deletes)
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
  delete from public.visit_items        where owner_id = p_user_id or created_by = p_user_id;
  delete from public.visit_fund_entries where user_id = p_user_id;
  delete from public.push_tokens      where user_id = p_user_id;
  update public.profiles set avatar_path = null where id = p_user_id;
  return v_paths;
end $$;
revoke all on function public.svc_delete_user_content(uuid) from public, anon, authenticated;
grant execute on function public.svc_delete_user_content(uuid) to service_role;

-- ---------------------------------------------------------------- grants
revoke all on function
  private.visit_text(text, int, boolean), private.visit_title_from_couple(text), private.visit_lock(uuid),
  private.visit_local_date(timestamptz, text), private.visit_has_day(public.visits, date),
  private.visit_trim_days(uuid), private.visit_ended(public.visits), private.visit_carry_over(uuid, uuid),
  private.soft_landing_until(uuid), private.finish_visit(uuid), private.finish_due_visits(),
  private.trg_couple_visit_sync(), private.visit_item_for(uuid, uuid, uuid),
  private.visit_item_changed(public.visit_items), private.fund_view(uuid, uuid),
  private.fund_recheck(uuid, uuid, uuid), private.trg_letter_visit(), private.visit_write_guard(uuid)
  from public, anon, authenticated;

revoke all on function
  public.upsert_visit(uuid, timestamptz, timestamptz, text, text, text, text, text, text), public.cancel_visit(uuid),
  public.get_visit(), public.get_visit_history(), public.visit_item_add(uuid, uuid, text, text, date),
  public.visit_item_toggle(uuid, boolean), public.visit_item_remove(uuid), public.visit_item_move(uuid, date, int),
  public.visit_day_set(uuid, date, text, text), public.set_fund(uuid, text, bigint, text, boolean),
  public.get_fund(), public.fund_add(uuid, bigint, text), public.fund_undo(uuid)
  from public, anon;
grant execute on function
  public.upsert_visit(uuid, timestamptz, timestamptz, text, text, text, text, text, text), public.cancel_visit(uuid),
  public.get_visit(), public.get_visit_history(), public.visit_item_add(uuid, uuid, text, text, date),
  public.visit_item_toggle(uuid, boolean), public.visit_item_remove(uuid), public.visit_item_move(uuid, date, int),
  public.visit_day_set(uuid, date, text, text), public.set_fund(uuid, text, bigint, text, boolean),
  public.get_fund(), public.fund_add(uuid, bigint, text), public.fund_undo(uuid)
  to authenticated;

-- ---------------------------------------------------------------- cron (registered like 0043)
do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping visits-finish registration';
    return;
  end if;
  begin
    execute 'select cron.unschedule(jobid) from cron.job where jobname=$1' using 'visits-finish';
    execute 'select cron.schedule($1,$2,$3)'
      using 'visits-finish','*/15 * * * *','select private.finish_due_visits()';
  exception when others then
    raise exception 'visits-finish cron registration failed: %',sqlerrm;
  end;
end $$;
