-- 0035: R15-46. The heart push to the partner carries the hearts THEY received today on THEIR day (recipient's time
-- zone), so the Couple widget's "N from Mika" means today for the person looking at it. The sender's own count
-- (sender's day) is unchanged: rate limit, return value (Quick Heart "N sent today", widget-action) and the broadcast.
-- The visible push text ("sent you N hearts today") and the first-heart rule use the recipient's day too.
-- Body otherwise identical to private.do_tap in 0033.

create or replace function private.do_tap(p_user uuid, p_client_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_couple uuid := private.active_couple_of(p_user);
  v_to uuid; v_tz text; v_to_tz text; v_count int; v_recv int; v_rows int; v_name text; v_visible boolean; v_payload jsonb;
begin
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  v_to := private.partner_of(v_couple, p_user);
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  select timezone, coalesce(display_name, 'Your partner') into v_tz, v_name from public.profiles where id = p_user;
  select timezone into v_to_tz from public.profiles where id = v_to;
  perform pg_advisory_xact_lock(hashtextextended('tap:' || p_user::text, 0));
  select count(*) into v_count from public.taps
   where sender_id = p_user and kind = 'heart'
     and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if exists (select 1 from public.taps where id = p_client_id) then
    -- the id exists: only a replay if it is the caller's own row
    if not exists (select 1 from public.taps where id = p_client_id and sender_id = p_user) then
      perform private.err('ID_CONFLICT');
    end if;
    return v_count;
  end if; -- idempotent replay
  if v_count >= 200 then perform private.err('RATE_LIMITED'); end if;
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
