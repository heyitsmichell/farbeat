-- Optional "sets off" time on a visit, for the distance widget.
-- See docs/CONTRACT-distance-widget-2026-12-25.md section 1.

-- {"<user id>": "2026-12-23T18:40:00.000Z"}: one time per person who travels
alter table public.visits add column departs jsonb not null default '{}'
  check (jsonb_typeof(departs) = 'object');

-- ---------------------------------------------------------------- helpers
-- the one stored form, so two values can be compared as they are
create function private.visit_depart_text(p timestamptz)
returns text language sql stable set search_path = '' as $$
  select to_char(p at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- check what the app sent ({"me": .., "partner": ..}) and key it by user id
create function private.visit_departs_read(
  p_departs jsonb, p_arrive timestamptz, p_traveler uuid, p_user uuid, p_partner uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare r record; v_who uuid; v_at timestamptz; v_out jsonb := '{}';
begin
  if jsonb_typeof(p_departs) <> 'object' then perform private.err('INVALID_ARGS'); end if;
  for r in select e.key, e.value from jsonb_each(p_departs) e loop
    if r.key not in ('me','partner') or jsonb_typeof(r.value) not in ('string','null') then
      perform private.err('INVALID_ARGS');
    end if;
    continue when jsonb_typeof(r.value) = 'null';
    -- full date, time and zone only: no words like 'tomorrow', no time without a zone
    if (r.value #>> '{}') !~
       '^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-]\d\d(:?\d\d)?)$' then
      perform private.err('INVALID_ARGS');
    end if;
    begin
      v_at := date_trunc('milliseconds', (r.value #>> '{}')::timestamptz);
    exception when data_exception then
      perform private.err('INVALID_ARGS');
    end;
    v_who := case r.key when 'me' then p_user else p_partner end;
    continue when p_traveler is not null and v_who <> p_traveler; -- this person does not travel
    if not (v_at < p_arrive and v_at >= date_trunc('milliseconds', p_arrive) - interval '72 hours') then
      perform private.err('INVALID_ARGS');
    end if;
    v_out := v_out || jsonb_build_object(v_who::text, private.visit_depart_text(v_at));
  end loop;
  return v_out;
end $$;

-- for callers that do not know the field: what survives a change of arrival or traveller
create function private.visit_departs_kept(
  p_departs jsonb, p_old_arrive timestamptz, p_new_arrive timestamptz, p_traveler uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(m.key, private.visit_depart_text(m.at)), '{}'::jsonb)
    from (select e.key,
                 -- not left yet: move with the arrival. Already left: the time stays.
                 case when p_new_arrive is distinct from p_old_arrive and e.value::timestamptz > now()
                      then e.value::timestamptz
                           + make_interval(secs => extract(epoch from p_new_arrive - p_old_arrive))
                      else e.value::timestamptz end as at
            from jsonb_each_text(p_departs) e
           where p_traveler is null or e.key = p_traveler::text) m
   where m.at < p_new_arrive and m.at >= date_trunc('milliseconds', p_new_arrive) - interval '72 hours'
$$;

revoke all on function
  private.visit_depart_text(timestamptz), private.visit_departs_read(jsonb, timestamptz, uuid, uuid, uuid),
  private.visit_departs_kept(jsonb, timestamptz, timestamptz, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------- old app: couples -> visits (from 0047)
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
             leave_at = case when leave_at > new.next_visit_at then leave_at end,
             departs = private.visit_departs_kept(departs, arrive_at, new.next_visit_at, traveler_id)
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

-- ---------------------------------------------------------------- upsert_visit (from 0047)
-- dropped first: an extra argument would otherwise leave two functions and the API refuses every call
drop function public.upsert_visit(uuid, timestamptz, timestamptz, text, text, text, text, text, text);

create function public.upsert_visit(
  p_id uuid, p_arrive_at timestamptz, p_leave_at timestamptz, p_traveler text, p_title text,
  p_place text, p_place_tz text, p_travel_note text, p_status text,
  p_departs jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid; v public.visits; v_open public.visits;
  v_title text; v_place text; v_note text; v_traveler uuid; v_status text; v_new boolean; v_name text;
  v_departs jsonb;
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
  -- null: an older app that does not know the field, so keep what is there
  if p_departs is not null then
    v_departs := private.visit_departs_read(p_departs, p_arrive_at, v_traveler, uid, v_partner);
  elsif v_new then
    v_departs := '{}'::jsonb;
  else
    v_departs := private.visit_departs_kept(v.departs, v.arrive_at, p_arrive_at, v_traveler);
  end if;

  if v_new then
    select * into v_open from public.visits where couple_id = v_couple and status in ('thinking','booked') for update;
    if found then
      if not private.visit_ended(v_open) then perform private.err('VISIT_EXISTS'); end if;
      perform private.finish_visit(v_open.id);
    end if;
    insert into public.visits (id, couple_id, arrive_at, leave_at, traveler_id, title, place_label, place_tz,
                               travel_note, status, created_by, departs)
    values (p_id, v_couple, p_arrive_at, p_leave_at, v_traveler, v_title, v_place, p_place_tz, v_note, v_status, uid,
            v_departs);
    perform private.visit_carry_over(p_id, v_couple);
  elsif (v.arrive_at, v.leave_at, v.traveler_id, v.title, v.place_label, v.place_tz, v.travel_note, v.status,
         v.departs)
        is distinct from (p_arrive_at, p_leave_at, v_traveler, v_title, v_place, p_place_tz, v_note, v_status,
         v_departs) then
    update public.visits set arrive_at = p_arrive_at, leave_at = p_leave_at, traveler_id = v_traveler,
           title = v_title, place_label = v_place, place_tz = p_place_tz, travel_note = v_note,
           status = v_status, departs = v_departs, updated_at = now()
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

revoke all on function public.upsert_visit(uuid, timestamptz, timestamptz, text, text, text, text, text, text, jsonb)
  from public, anon;
grant execute on function public.upsert_visit(uuid, timestamptz, timestamptz, text, text, text, text, text, text, jsonb)
  to authenticated;
