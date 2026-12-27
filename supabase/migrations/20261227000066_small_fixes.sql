-- Four small fixes: QA-P2-275, QA-P2-215, QA-P2-216 (time zone half) and blocks and reports in the data export.
-- create or replace keeps the grants that the earlier migrations set.

-- ---------------------------------------------------------------- QA-P2-275: hearts counted per couple
-- Body otherwise identical to private.do_tap in 0035.
create or replace function private.do_tap(p_user uuid, p_client_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_couple uuid := private.active_couple_of(p_user);
  v_to uuid; v_tz text; v_to_tz text; v_all int; v_count int; v_recv int; v_rows int; v_name text; v_visible boolean; v_payload jsonb;
begin
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  v_to := private.partner_of(v_couple, p_user);
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  select timezone, coalesce(display_name, 'Your partner') into v_tz, v_name from public.profiles where id = p_user;
  select timezone into v_to_tz from public.profiles where id = v_to;
  perform pg_advisory_xact_lock(hashtextextended('tap:' || p_user::text, 0));
  -- QA-P2-275: the count shown is this couple's only; the daily limit still counts every heart the sender sent
  select count(*), count(*) filter (where couple_id = v_couple) into v_all, v_count from public.taps
   where sender_id = p_user and kind = 'heart'
     and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if exists (select 1 from public.taps where id = p_client_id) then
    -- the id exists: only a replay if it is the caller's own row
    if not exists (select 1 from public.taps where id = p_client_id and sender_id = p_user) then
      perform private.err('ID_CONFLICT');
    end if;
    return v_count;
  end if; -- idempotent replay
  if v_all >= 200 then perform private.err('RATE_LIMITED'); end if;
  insert into public.taps (id, couple_id, sender_id) values (p_client_id, v_couple, p_user)
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return v_count; end if;
  v_count := v_count + 1;
  -- hearts from this sender in this couple on the recipient's day (includes the one just inserted)
  select count(*) into v_recv from public.taps
   where sender_id = p_user and couple_id = v_couple and kind = 'heart'
     and (created_at at time zone coalesce(v_to_tz, v_tz))::date = (now() at time zone coalesce(v_to_tz, v_tz))::date;
  perform private.broadcast(v_couple, 'tap', jsonb_build_object(
    'sender_id', p_user, 'client_id', p_client_id, 'today_count', v_count));
  v_payload := jsonb_build_object('couple_id', v_couple, 'sender_id', p_user, 'today_count', v_recv);
  v_visible := not private.is_asleep(v_to) and (
    v_recv = 1 or not exists (
      select 1 from public.notification_outbox o
       where o.recipient_id = v_to and o.kind = 'tap' and not o.silent
         and o.created_at > now() - interval '3 hours'));
  if v_visible then
    insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key)
    values (v_to, 'tap', v_name,
            case when v_recv = 1 then v_name || ' is thinking of you 💗'
                 else v_name || ' sent you ' || v_recv || ' hearts today 💗' end,
            v_payload, false, 'tap');
    -- DUO-08: a visible push never reaches the Android headless task, so also queue a silent one for the Couple widget
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    values (v_to, 'tap', v_payload, true, 'tap_refresh');
  else
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    values (v_to, 'tap', v_payload, true, 'tap');
  end if;
  return v_count;
end $$;

-- ---------------------------------------------------------------- QA-P2-215: moving a date keeps the paper plane's start
-- The same visit is an open one saved before this transaction (a new one is created inside it) that had not ended,
-- or that already carries the new date (upsert_visit writes the visit first).
-- security definer: the shipped app updates couples directly and has no access to visits.
create or replace function private.trg_countdown_start()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.next_visit_at is distinct from old.next_visit_at then
    if old.countdown_started_at is null or old.next_visit_at is null or new.next_visit_at is null
       or not exists (
         select 1 from public.visits v
          where v.couple_id = new.id and v.status in ('thinking','booked') and v.created_at < now()
            and (v.arrive_at = new.next_visit_at or coalesce(v.leave_at, v.arrive_at) > now()))
    then
      new.countdown_started_at := now();
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- QA-P2-216: days of a place without a time zone
-- The same zone the app shows: the home of whoever is not travelling. When both travel, each phone uses its own
-- zone, so a day is accepted if it is inside the visit in either one. UTC only if there is nobody to ask.
create or replace function private.visit_has_day(v public.visits, p_day date)
returns boolean language sql stable set search_path = '' as $$
  select p_day >= min(private.visit_local_date(v.arrive_at, z.tz))
     and p_day <= max(coalesce(private.visit_local_date(v.leave_at, z.tz),
                               private.visit_local_date(v.arrive_at, z.tz) + 366))
    from (select 1) one
    left join (
      select v.place_tz as tz where v.place_tz is not null
      union all
      select p.timezone from public.couple_members m join public.profiles p on p.id = m.user_id
       where v.place_tz is null and m.couple_id = v.couple_id and m.user_id is distinct from v.traveler_id
    ) z on true
$$;

-- ---------------------------------------------------------------- the caller's own blocks and reports, for export-data
-- Both tables are private; only what the person made: nothing about reports by others, no snapshot, no handling.
create function public.svc_export_safety(p_user uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('created_at', b.created_at, 'blocked_name', b.blocked_name)
                                         order by b.created_at, b.blocked_id)
                          from private.blocks b where b.blocker_id = p_user), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('created_at', r.created_at, 'kind', r.kind,
                                          'reason', r.reason, 'note', r.note) order by r.created_at, r.id)
                           from private.reports r where r.reporter_id = p_user), '[]'::jsonb))
$$;
revoke all on function public.svc_export_safety(uuid) from public, anon, authenticated;
grant execute on function public.svc_export_safety(uuid) to service_role;
