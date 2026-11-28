-- QA-O19 / QA-O20 (2026-11-28)
-- O19: the wake-up digest names the partner instead of "Your partner".
-- O20: hearts after the first one of the day were always silent. Now a heart alerts again when the
--      recipient has had no visible heart alert for 3 hours, with a running count ("Mika sent you 4 hearts today").
--      Quick bursts stay quiet: the 2nd heart a minute after the 1st is still silent.

-- doc 02 §7.1: awake or urgent -> alert now; asleep -> silent now + one digest at sleep_end
create or replace function private.notify_user(
  p_recipient uuid, p_kind text, p_title text, p_body text, p_data jsonb,
  p_collapse text default null, p_urgent boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare v_asleep boolean; v_dnw boolean; v_digest_at timestamptz; v_couple uuid; v_from uuid; v_name text;
begin
  select do_not_wake into v_dnw from public.profiles where id = p_recipient;
  v_asleep := private.is_asleep(p_recipient);
  if not v_asleep or (p_urgent and not coalesce(v_dnw, false)) then
    insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key)
    values (p_recipient, p_kind, p_title, p_body, p_data, false, p_collapse);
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
end $$;

create or replace function private.do_tap(p_user uuid, p_client_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_couple uuid := private.active_couple_of(p_user);
  v_to uuid; v_tz text; v_count int; v_rows int; v_name text; v_visible boolean;
begin
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  v_to := private.partner_of(v_couple, p_user);
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  select timezone, coalesce(display_name, 'Your partner') into v_tz, v_name from public.profiles where id = p_user;
  perform pg_advisory_xact_lock(hashtextextended('tap:' || p_user::text, 0));
  select count(*) into v_count from public.taps
   where sender_id = p_user and kind = 'heart'
     and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if exists (select 1 from public.taps where id = p_client_id) then return v_count; end if; -- idempotent replay
  if v_count >= 200 then perform private.err('RATE_LIMITED'); end if;
  insert into public.taps (id, couple_id, sender_id) values (p_client_id, v_couple, p_user)
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return v_count; end if;
  v_count := v_count + 1;
  perform private.broadcast(v_couple, 'tap', jsonb_build_object(
    'sender_id', p_user, 'client_id', p_client_id, 'today_count', v_count));
  v_visible := not private.is_asleep(v_to) and (
    v_count = 1 or not exists (
      select 1 from public.notification_outbox o
       where o.recipient_id = v_to and o.kind = 'tap' and not o.silent
         and o.created_at > now() - interval '3 hours'));
  if v_visible then
    insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key)
    values (v_to, 'tap', v_name,
            case when v_count = 1 then v_name || ' is thinking of you 💗'
                 else v_name || ' sent you ' || v_count || ' hearts today 💗' end,
            jsonb_build_object('couple_id', v_couple, 'sender_id', p_user, 'today_count', v_count), false, 'tap');
  else
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    values (v_to, 'tap', jsonb_build_object('couple_id', v_couple, 'sender_id', p_user, 'today_count', v_count),
            true, 'tap');
  end if;
  return v_count;
end $$;

