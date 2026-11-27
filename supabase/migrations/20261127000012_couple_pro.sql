-- Farbeat Pro (2026-11-27; internal ids stay couple_pro): lifetime + gift aware premium, get_pro_status, free limits with PRO_REQUIRED gates,
-- gift flow, trial reminder. Source of truth: docs/SUBSCRIPTION-PLAN-2026-11-27.md "Build contract".
-- Model: one stored premium state per couple (couples.is_premium + pro_* columns), recomputed by
-- private.recompute_couple_premium from (a) the members' user_entitlements (subscription | lifetime) and
-- (b) opened gifts (pro_gifts). private.is_couple_premium (0002) keeps working unchanged: gifts store
-- subscription_expires_at = until, lifetime stores NULL.

-- ---------------------------------------------------------------- columns
alter table public.user_entitlements
  add column if not exists trial_ends_at timestamptz,
  add column if not exists will_renew boolean not null default true,
  add column if not exists source text not null default 'subscription';
alter table public.user_entitlements drop constraint if exists user_entitlements_source_check;
alter table public.user_entitlements add constraint user_entitlements_source_check
  check (source in ('subscription', 'lifetime'));
update public.user_entitlements set source = 'lifetime' where is_active and expires_at is null;

alter table public.couples
  add column if not exists pro_source text,
  add column if not exists pro_period_type text,
  add column if not exists pro_trial_ends_at timestamptz,
  add column if not exists pro_will_renew boolean not null default false,
  add column if not exists pro_trial_reminded_for timestamptz;
alter table public.couples drop constraint if exists couples_pro_source_check;
alter table public.couples add constraint couples_pro_source_check
  check (pro_source is null or pro_source in ('subscription', 'lifetime', 'gift'));

alter table public.couple_members
  add column if not exists first_voice_used boolean not null default false,
  add column if not exists celebrate_pro boolean not null default false;
-- backfill the one free morning voice per sender
update public.couple_members m set first_voice_used = true
 where exists (select 1 from public.morning_voices v where v.couple_id = m.couple_id and v.sender_id = m.user_id);

-- ---------------------------------------------------------------- outbox kind
alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('vibe','vibe_urgent','prompt_answered','date_match','memory_added','digest',
                  'entitlement_refresh','visit_live_activity',
                  'tap','heartbeat','tuck_in','letter_sent','letter_opened','weather_updated',
                  'hug','touch','game_round',
                  'voice','call_proposal','doodle','ritual',
                  'trial_reminder'));

-- ---------------------------------------------------------------- gifts
-- One row per gift. An intent (before purchase) has transaction_id NULL; a purchased gift has
-- transaction_id, purchased_at and until. No client access: RPCs only.
create table public.pro_gifts (
  id             uuid primary key default gen_random_uuid(),
  from_user      uuid not null references auth.users (id) on delete cascade,
  note           text check (note is null or char_length(note) <= 140),
  opens_at       timestamptz not null,
  until          timestamptz,
  transaction_id text unique,
  purchased_at   timestamptz,
  created_at     timestamptz not null default clock_timestamp(),
  check ((transaction_id is null and until is null) or (transaction_id is not null and until is not null))
);
create index pro_gifts_user_idx on public.pro_gifts (from_user, created_at desc);
alter table public.pro_gifts enable row level security;
revoke all on public.pro_gifts from public, anon, authenticated;
grant all on public.pro_gifts to service_role;

-- ---------------------------------------------------------------- gate helper
create or replace function private.require_pro(p_couple uuid, p_feature text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_couple_premium(p_couple) then
    raise exception using errcode = 'P0001', message = 'PRO_REQUIRED', detail = p_feature, hint = p_feature;
  end if;
end $$;
revoke all on function private.require_pro(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- premium recompute (lifetime + gift aware)
create or replace function private.recompute_couple_premium(p_couple_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.couples;
  v_user uuid; v_exp timestamptz; v_src text; v_period text; v_trial timestamptz; v_renew boolean := false;
  v_found boolean := false; v_was boolean;
begin
  select * into c from public.couples where id = p_couple_id for update;
  if not found then return; end if;
  v_was := c.is_premium and (c.subscription_expires_at is null or c.subscription_expires_at > now());
  if c.status = 'active' then
    -- 1. subscription / lifetime on either member (non-expiring first, then the latest expiry)
    select e.user_id, e.expires_at, e.source,
           case when e.source = 'subscription' then case when lower(e.period_type) = 'trial' then 'trial' else 'normal' end end,
           case when e.source = 'subscription' and lower(e.period_type) = 'trial' then coalesce(e.trial_ends_at, e.expires_at) end,
           e.source = 'subscription' and e.will_renew
      into v_user, v_exp, v_src, v_period, v_trial, v_renew
    from public.couple_members m
    join public.user_entitlements e on e.user_id = m.user_id
    where m.couple_id = p_couple_id and m.left_at is null
      and e.is_active and (e.expires_at is null or e.expires_at > now())
    order by e.expires_at desc nulls first
    limit 1;
    v_found := found;
    -- 2. an opened gift bought by a current member
    if not v_found then
      select g.from_user, g.until into v_user, v_exp
      from public.pro_gifts g
      join public.couple_members m on m.user_id = g.from_user and m.couple_id = p_couple_id and m.left_at is null
      where g.transaction_id is not null and g.opens_at <= now() and g.until > now()
      order by g.until desc
      limit 1;
      v_found := found;
      if v_found then v_src := 'gift'; v_period := null; v_trial := null; v_renew := false; end if;
    end if;
  end if;
  if v_found then
    update public.couples set is_premium = true, subscribed_by_user_id = v_user, subscription_expires_at = v_exp,
           pro_source = v_src, pro_period_type = v_period, pro_trial_ends_at = v_trial, pro_will_renew = coalesce(v_renew, false)
    where id = p_couple_id
      and (is_premium is distinct from true or subscribed_by_user_id is distinct from v_user
           or subscription_expires_at is distinct from v_exp or pro_source is distinct from v_src
           or pro_period_type is distinct from v_period or pro_trial_ends_at is distinct from v_trial
           or pro_will_renew is distinct from coalesce(v_renew, false));
    if not v_was then
      -- the partner is celebrated once; the payer is not
      update public.couple_members set celebrate_pro = true
       where couple_id = p_couple_id and left_at is null and user_id <> v_user;
    end if;
  else
    update public.couples set is_premium = false, subscribed_by_user_id = null, subscription_expires_at = null,
           pro_source = null, pro_period_type = null, pro_trial_ends_at = null, pro_will_renew = false
    where id = p_couple_id
      and (is_premium or subscribed_by_user_id is not null or subscription_expires_at is not null
           or pro_source is not null or pro_period_type is not null or pro_trial_ends_at is not null or pro_will_renew);
    update public.couple_members set celebrate_pro = false where couple_id = p_couple_id and celebrate_pro;
  end if;
  perform private.broadcast(p_couple_id, 'pro_changed', jsonb_build_object(
    'pro', v_found, 'source', case when v_found then v_src else 'none' end));
end $$;

-- ---------------------------------------------------------------- svc_apply_entitlement (extended, same 7 leading args)
drop function if exists public.svc_apply_entitlement(uuid, boolean, timestamptz, text, text, text, boolean);
create or replace function public.svc_apply_entitlement(
  p_user_id uuid, p_is_active boolean, p_expires_at timestamptz, p_product_id text,
  p_store text, p_period_type text, p_in_grace boolean,
  p_trial_ends_at timestamptz default null, p_will_renew boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare v_couple uuid; v_source text := case when p_is_active and p_expires_at is null then 'lifetime' else 'subscription' end;
begin
  insert into public.user_entitlements (user_id, is_active, expires_at, product_id, store, period_type, in_grace_period,
                                        trial_ends_at, will_renew, source, updated_at)
  values (p_user_id, p_is_active, p_expires_at, p_product_id, p_store, p_period_type, coalesce(p_in_grace, false),
          p_trial_ends_at, coalesce(p_will_renew, true), v_source, now())
  on conflict (user_id) do update set is_active = excluded.is_active, expires_at = excluded.expires_at,
    product_id = excluded.product_id, store = excluded.store, period_type = excluded.period_type,
    in_grace_period = excluded.in_grace_period, trial_ends_at = excluded.trial_ends_at,
    will_renew = excluded.will_renew, source = excluded.source, updated_at = now();
  select m.couple_id into v_couple from public.couple_members m where m.user_id = p_user_id and m.left_at is null;
  if v_couple is not null then perform private.recompute_couple_premium(v_couple); end if;
end $$;
revoke all on function public.svc_apply_entitlement(uuid, boolean, timestamptz, text, text, text, boolean, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function public.svc_apply_entitlement(uuid, boolean, timestamptz, text, text, text, boolean, timestamptz, boolean)
  to service_role;

-- ---------------------------------------------------------------- gift RPCs
create or replace function public.create_gift_intent(p_opens_at timestamptz, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_note text := nullif(btrim(p_note), ''); v_opens timestamptz; v_id uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if private.active_couple_of(uid) is null then perform private.err('NOT_PAIRED'); end if;
  v_opens := coalesce(p_opens_at, now());
  if v_opens < now() - interval '5 minutes' or v_opens > now() + interval '400 days' then
    perform private.err('INVALID_OPENS_AT');
  end if;
  if v_note is not null and char_length(v_note) > 140 then perform private.err('INVALID_NOTE'); end if;
  if (select count(*) from public.pro_gifts where from_user = uid and transaction_id is null) >= 20 then
    perform private.err('RATE_LIMITED');
  end if;
  insert into public.pro_gifts (from_user, note, opens_at) values (uid, v_note, greatest(v_opens, now()))
  returning id into v_id;
  return v_id;
end $$;

-- service role (webhook): idempotent on the store transaction id
create or replace function public.svc_apply_gift(p_user uuid, p_transaction_id text, p_purchased_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_opens timestamptz; v_bought timestamptz; v_couple uuid;
begin
  if p_user is null or p_transaction_id is null or btrim(p_transaction_id) = '' then
    raise exception 'invalid gift' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('gift:' || p_transaction_id, 0));
  select id into v_id from public.pro_gifts where transaction_id = p_transaction_id;
  if found then return v_id; end if;                              -- replay
  v_bought := least(coalesce(p_purchased_at, now()), now());
  select id, opens_at into v_id, v_opens from public.pro_gifts
   where from_user = p_user and transaction_id is null order by created_at desc, id limit 1 for update;
  if found then
    v_opens := greatest(v_opens, v_bought);
    update public.pro_gifts set transaction_id = p_transaction_id, purchased_at = v_bought,
           opens_at = v_opens, until = v_opens + interval '365 days'
     where id = v_id;
  else
    v_opens := v_bought;                                          -- no intent: opens now
    insert into public.pro_gifts (from_user, opens_at, until, transaction_id, purchased_at)
    values (p_user, v_opens, v_opens + interval '365 days', p_transaction_id, v_bought)
    returning id into v_id;
  end if;
  select m.couple_id into v_couple from public.couple_members m where m.user_id = p_user and m.left_at is null;
  if v_couple is not null then perform private.recompute_couple_premium(v_couple); end if;
  return v_id;
end $$;
revoke all on function public.svc_apply_gift(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.svc_apply_gift(uuid, text, timestamptz) to service_role;

-- ---------------------------------------------------------------- status + celebration
create or replace function public.get_pro_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; c public.couples; v_pro boolean := false; v_src text := 'none';
  v_payer uuid; v_period text; v_renews timestamptz; v_expires timestamptz; v_trial timestamptz;
  v_gift jsonb; v_voice boolean := false; v_touches int := 0; v_celebrate boolean := false; e public.user_entitlements;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is not null then
    select * into c from public.couples where id = v_couple;
    v_pro := private.is_couple_premium(v_couple);
    if v_pro then
      v_src := coalesce(c.pro_source, case when c.subscription_expires_at is null then 'lifetime' else 'subscription' end);
      v_payer := c.subscribed_by_user_id;
      if v_src = 'subscription' then
        v_period := coalesce(c.pro_period_type, 'normal');
        v_trial := case when v_period = 'trial' then c.pro_trial_ends_at end;
        if c.pro_will_renew then v_renews := c.subscription_expires_at; else v_expires := c.subscription_expires_at; end if;
      elsif v_src = 'gift' then
        v_expires := c.subscription_expires_at;
      end if;
    end if;
    select coalesce(m.first_voice_used, false), coalesce(m.celebrate_pro, false) into v_voice, v_celebrate
      from public.couple_members m where m.couple_id = v_couple and m.user_id = uid and m.left_at is null;
    v_touches := (select count(*) from public.touch_patterns t where t.couple_id = v_couple);
    -- an opened gift is visible to both partners; a scheduled one only to its buyer (keeps the surprise)
    select jsonb_build_object('from_id', g.from_user, 'note', g.note, 'opens_at', g.opens_at, 'until', g.until) into v_gift
      from public.pro_gifts g
      join public.couple_members m on m.user_id = g.from_user and m.couple_id = v_couple and m.left_at is null
     where g.transaction_id is not null and g.until > now()
       and (g.opens_at <= now() or g.from_user = uid)
     order by g.opens_at desc limit 1;
  else
    -- not paired: the payer keeps what they bought (their own entitlement or gift)
    select * into e from public.user_entitlements ue
     where ue.user_id = uid and ue.is_active and (ue.expires_at is null or ue.expires_at > now());
    if found then
      v_pro := true; v_payer := uid; v_src := e.source;
      if e.source = 'subscription' then
        v_period := case when lower(e.period_type) = 'trial' then 'trial' else 'normal' end;
        v_trial := case when v_period = 'trial' then coalesce(e.trial_ends_at, e.expires_at) end;
        if e.will_renew then v_renews := e.expires_at; else v_expires := e.expires_at; end if;
      end if;
    else
      select g.until into v_expires from public.pro_gifts g
       where g.from_user = uid and g.transaction_id is not null and g.opens_at <= now() and g.until > now()
       order by g.until desc limit 1;
      if found then v_pro := true; v_payer := uid; v_src := 'gift'; end if;
    end if;
  end if;
  return jsonb_build_object(
    'pro', v_pro,
    'source', v_src,
    'payer_id', v_payer,
    'is_payer', v_payer is not null and v_payer = uid,
    'period_type', v_period,
    'renews_at', v_renews,
    'expires_at', v_expires,
    'trial_ends_at', v_trial,
    'gift', v_gift,
    'free', jsonb_build_object(
      'voice_first_used', v_voice,
      'custom_touches_used', v_touches,
      'custom_touches_limit', 2,
      'ritual_free_kinds', jsonb_build_array('tea'),
      'mission_swaps_pro_only', true),
    'celebrate_partner_unlock', v_pro and v_celebrate and v_payer is distinct from uid);
end $$;

create or replace function public.ack_pro_celebration()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  update public.couple_members set celebrate_pro = false where user_id = uid and left_at is null and celebrate_pro;
end $$;

revoke all on function public.create_gift_intent(timestamptz, text), public.get_pro_status(),
  public.ack_pro_celebration() from public, anon;
grant execute on function public.create_gift_intent(timestamptz, text), public.get_pro_status(),
  public.ack_pro_celebration() to authenticated;

-- ---------------------------------------------------------------- cron jobs
-- gift opens / gift or subscription window ends: recompute (and broadcast pro_changed) for those couples only
create or replace function private.process_pro_gifts()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in
    select c.id from public.couples c
     where c.status = 'active' and not c.is_premium
       and exists (select 1 from public.pro_gifts g
                   join public.couple_members m on m.user_id = g.from_user and m.couple_id = c.id and m.left_at is null
                   where g.transaction_id is not null and g.opens_at <= now() and g.until > now())
    union
    select c.id from public.couples c
     where c.is_premium and c.subscription_expires_at is not null and c.subscription_expires_at <= now()
    union
    -- gift ended early (refund/revoke) or its window moved: source says gift but no live gift backs it
    select c.id from public.couples c
     where c.is_premium and c.pro_source = 'gift'
       and not exists (select 1 from public.pro_gifts g
                   join public.couple_members m on m.user_id = g.from_user and m.couple_id = c.id and m.left_at is null
                   where g.transaction_id is not null and g.opens_at <= now() and g.until > now())
  loop
    perform private.recompute_couple_premium(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function private.process_pro_gifts() from public, anon, authenticated;

-- push both partners once, 48 h before a trial that will convert (idempotent per trial_ends_at)
create or replace function private.enqueue_trial_reminders()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; m record; n int := 0; v_tz text;
begin
  for r in
    select c.id, c.pro_trial_ends_at from public.couples c
     where c.status = 'active' and c.is_premium and c.pro_source = 'subscription' and c.pro_period_type = 'trial'
       and c.pro_will_renew and c.pro_trial_ends_at is not null
       and c.pro_trial_ends_at > now() and c.pro_trial_ends_at <= now() + interval '48 hours'
       and c.pro_trial_reminded_for is distinct from c.pro_trial_ends_at
     for update of c skip locked
  loop
    for m in select cm.user_id from public.couple_members cm where cm.couple_id = r.id and cm.left_at is null loop
      select coalesce(timezone, 'UTC') into v_tz from public.profiles where id = m.user_id;
      perform private.notify_user(m.user_id, 'trial_reminder', 'Farbeat Pro',
        'Your Farbeat Pro trial ends ' || to_char(r.pro_trial_ends_at at time zone coalesce(v_tz, 'UTC'), 'FMDay')
          || '. It''s $29.99 a year after that, or cancel in your store settings.',
        jsonb_build_object('couple_id', r.id, 'trial_ends_at', r.pro_trial_ends_at), 'trial_reminder');
    end loop;
    update public.couples set pro_trial_reminded_for = r.pro_trial_ends_at where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function private.enqueue_trial_reminders() from public, anon, authenticated;

do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping Pro schedules';
    return;
  end if;
  perform cron.schedule('pro-gifts', '*/15 * * * *', $c$select private.process_pro_gifts()$c$);
  perform cron.schedule('trial-reminders', '*/15 * * * *', $c$select private.enqueue_trial_reminders()$c$);
exception when others then
  raise notice 'Pro cron scheduling skipped: %', sqlerrm;
end $$;

-- ---------------------------------------------------------------- gated RPCs (originals: 0009 / 0010 + the gate)
create or replace function public.queue_morning_voice(p_client_id uuid, p_path text, p_duration_ms int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_deliver timestamptz; v_name text; p public.profiles;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('voice:' || uid::text, 0));
  if exists (select 1 from public.morning_voices where id = p_client_id) then return p_client_id; end if; -- replay
  -- Couple Pro: one free morning voice per sender, then Pro
  if exists (select 1 from public.couple_members where couple_id = v_couple and user_id = uid and first_voice_used) then
    perform private.require_pro(v_couple, 'voice');
  end if;
  if p_duration_ms is null or p_duration_ms not between 500 and 30000 then perform private.err('INVALID_DURATION'); end if;
  if p_path is null or char_length(p_path) > 300
     or p_path not like v_couple::text || '/' || uid::text || '/%'
     or p_path not like '%.m4a' or position('..' in p_path) > 0 then
    perform private.err('INVALID_PATH');
  end if;
  select * into p from public.profiles where id = v_to;
  if not found or p.sleep_start = p.sleep_end then
    v_deliver := now();                          -- no sleep window: deliver right away
  else
    v_deliver := coalesce(private.next_sleep_end(v_to), now());
  end if;
  -- at most one undelivered voice per sender: replace the queued one
  perform private.release_due_voices(uid);
  with s as (
    update public.morning_voices set superseded_at = now()
     where sender_id = uid and released_at is null and superseded_at is null
    returning id)
  update public.notification_outbox o set sent_at = now()
    from s where o.kind = 'voice' and o.sent_at is null and o.payload ->> 'voice_id' = s.id::text;
  insert into public.morning_voices (id, couple_id, sender_id, recipient_id, storage_path, duration_ms, deliver_after)
  values (p_client_id, v_couple, uid, v_to, p_path, p_duration_ms, v_deliver);
  update public.couple_members set first_voice_used = true where couple_id = v_couple and user_id = uid;
  v_name := private.display_name_of(uid);
  insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key, deliver_after)
  values (v_to, 'voice', v_name, v_name || ' left you a good-morning voice note',
          jsonb_build_object('couple_id', v_couple, 'sender_id', uid, 'voice_id', p_client_id),
          false, 'voice', v_deliver);
  if v_deliver > now() then
    perform private.broadcast(v_couple, 'voice_ready', jsonb_build_object(
      'id', p_client_id, 'sender_id', uid, 'recipient_id', v_to, 'deliver_after', v_deliver, 'state', 'queued'));
  else
    perform private.release_due_voices(uid);
  end if;
  return p_client_id;
end $$;

create or replace function public.start_ritual(p_client_id uuid, p_kind text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; s public.ritual_sessions; v_name text; v_label text;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_kind is null or p_kind not in ('tea','cook','song','moon') then perform private.err('INVALID_KIND'); end if;
  if p_kind <> 'tea' then perform private.require_pro(v_couple, 'ritual'); end if; -- Couple Pro: tea stays free
  perform pg_advisory_xact_lock(hashtextextended('ritual:' || v_couple::text, 0));
  if exists (select 1 from public.ritual_sessions where id = p_client_id) then return p_client_id; end if; -- replay
  -- sessions forgotten open for 6 h are closed (no cargo)
  update public.ritual_sessions set ended_at = now()
   where couple_id = v_couple and ended_at is null and started_at < now() - interval '6 hours';
  select * into s from public.ritual_sessions where couple_id = v_couple and ended_at is null;
  if found then
    if s.kind = p_kind then return s.id; end if;
    perform private.err('RITUAL_OPEN');
  end if;
  insert into public.ritual_sessions (id, couple_id, kind, started_by) values (p_client_id, v_couple, p_kind, uid);
  perform private.mark_day(v_couple);
  perform private.broadcast(v_couple, 'ritual', jsonb_build_object(
    'id', p_client_id, 'kind', p_kind, 'state', 'started', 'started_by', uid));
  v_name := private.display_name_of(uid);
  v_label := case p_kind when 'tea' then 'tea time' when 'cook' then 'a cook-along'
                         when 'song' then 'a listen-along' else 'a moon watch' end;
  perform private.notify_user(v_to, 'ritual', v_name, v_name || ' started ' || v_label || '. Join in?',
    jsonb_build_object('couple_id', v_couple, 'ritual_id', p_client_id, 'kind', p_kind, 'started_by', uid),
    'ritual');
  return p_client_id;
end $$;

create or replace function public.save_touch_pattern(p_id uuid, p_name text, p_color text, p_pattern jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; v_name text := btrim(p_name); v_existing uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  if p_id is null then perform private.err('INVALID_PATTERN'); end if;
  if v_name is null or char_length(v_name) not between 1 and 24 then perform private.err('INVALID_NAME'); end if;
  if p_color is null or p_color not in ('blush','butter','lavender','sky','mint','rose') then
    perform private.err('INVALID_COLOR');
  end if;
  if not private.valid_touch_pattern(p_pattern) then perform private.err('INVALID_PATTERN'); end if;
  perform pg_advisory_xact_lock(hashtextextended('touchpat:' || v_couple::text, 0));
  select couple_id into v_existing from public.touch_patterns where id = p_id;
  if found then
    if v_existing <> v_couple then perform private.err('PATTERN_NOT_FOUND'); end if;
    update public.touch_patterns
       set name = v_name, color = p_color, pattern = p_pattern, updated_at = now()
     where id = p_id;
  else
    -- Couple Pro: 2 custom patterns free (the built-in Heart is not a row); editing an existing one stays free
    if (select count(*) from public.touch_patterns where couple_id = v_couple) >= 2 then
      perform private.require_pro(v_couple, 'touch');
    end if;
    if (select count(*) from public.touch_patterns where couple_id = v_couple) >= 12 then
      perform private.err('PATTERN_LIMIT');
    end if;
    insert into public.touch_patterns (id, couple_id, created_by, name, color, pattern)
    values (p_id, v_couple, uid, v_name, p_color, p_pattern);
  end if;
  return p_id;
end $$;

create or replace function public.start_guess_round(
  p_client_id uuid, p_question_id uuid, p_custom text, p_options text[], p_choice int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_q text; v_opts text[]; v_name text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  v_to := case when v_couple is null then null else private.partner_of(v_couple, uid) end;
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  if p_client_id is null then perform private.err('INVALID_ROUND'); end if;
  if exists (select 1 from public.game_rounds where id = p_client_id and asker_id = uid) then
    return p_client_id;                                           -- idempotent replay
  end if;
  if p_question_id is not null then
    select body, options into v_q, v_opts from public.game_questions where id = p_question_id;
    if not found then perform private.err('QUESTION_NOT_FOUND'); end if;
  else
    perform private.require_pro(v_couple, 'guess_custom'); -- Couple Pro: catalog questions stay free
    v_q := btrim(p_custom);
    v_opts := p_options;
    if v_q is null or char_length(v_q) not between 1 and 140 then perform private.err('INVALID_ROUND'); end if;
    if v_opts is null or cardinality(v_opts) not between 2 and 4
       or exists (select 1 from unnest(v_opts) o where o is null or char_length(btrim(o)) not between 1 and 60) then
      perform private.err('INVALID_ROUND');
    end if;
  end if;
  if p_choice is null or p_choice not between 0 and cardinality(v_opts) - 1 then
    perform private.err('INVALID_CHOICE');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('game:' || uid::text, 0));
  if exists (select 1 from public.game_rounds
             where asker_id = uid and guess_choice is null and cancelled_at is null) then
    perform private.err('ROUND_OPEN');
  end if;
  insert into public.game_rounds (id, couple_id, asker_id, question_id, question, options)
  values (p_client_id, v_couple, uid, p_question_id, v_q, v_opts);
  insert into private.game_round_secrets (round_id, asker_choice) values (p_client_id, p_choice);
  perform private.broadcast(v_couple, 'game_round', jsonb_build_object(
    'id', p_client_id, 'asker_id', uid, 'question', v_q, 'options', to_jsonb(v_opts), 'status', 'open'));
  select coalesce(display_name, 'Your partner') into v_name from public.profiles where id = uid;
  perform private.notify_user(v_to, 'game_round', v_name, v_name || ' has a question for you',
    jsonb_build_object('couple_id', v_couple, 'round_id', p_client_id, 'asker_id', uid), 'game_round');
  return p_client_id;
end $$;

create or replace function public.swap_mission()
returns table (mission_id uuid, body text, week_start date, swaps int, done_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; um public.user_missions; v_new uuid;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  perform private.require_pro(v_couple, 'mission_swap'); -- Couple Pro
  um := private.ensure_mission(uid, v_couple);
  if um.done_at is not null then perform private.err('MISSION_DONE'); end if;
  if um.swaps >= 2 then perform private.err('SWAP_LIMIT'); end if;
  v_new := private.pick_mission(uid, um.mission_id);
  update public.user_missions u set mission_id = v_new, swaps = u.swaps + 1
   where u.id = um.id returning * into um;
  return query select um.mission_id, c.body, um.week_start, um.swaps, um.done_at
                 from public.mission_catalog c where c.id = um.mission_id;
end $$;

-- CREATE OR REPLACE keeps the existing grants. Re-derive source/period/celebration state for couples that are already premium.
select private.recompute_couple_premium(id) from public.couples where is_premium;
