-- 0032: QA-F-iOS02 + QA-E-iOS03.
-- 1) get_pro_status gains last_expired_at: newest past expiry (subscription, entitlement or gift) when the caller has no active Pro.
--    Everything else is unchanged from 0026.
-- 2) call proposals expire: new status 'expired'; sweep private.expire_call_proposals() runs every 10 minutes via pg_cron.

create or replace function public.get_pro_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; c public.couples; v_pro boolean := false; v_src text := 'none';
  v_payer uuid; v_period text; v_renews timestamptz; v_expires timestamptz; v_trial timestamptz;
  v_gift jsonb; v_voice boolean := false; v_touches int := 0; v_celebrate boolean := false; e public.user_entitlements;
  v_grace boolean := false; v_grace_until timestamptz; v_store text; v_pe public.user_entitlements; v_last timestamptz;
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
    -- a scheduled gift stays a full surprise: only its buyer sees it before it opens
    select jsonb_build_object('from_id', g.from_user,
             'from_name', (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = g.from_user),
             'note', g.note,
             'opens_at', g.opens_at, 'until', g.until, 'opened', g.opens_at <= now()) into v_gift
      from public.pro_gifts g
      join public.couple_members m on m.user_id = coalesce(g.to_user, g.from_user) and m.couple_id = v_couple and m.left_at is null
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
       where coalesce(g.to_user, g.from_user) = uid and g.transaction_id is not null and g.opens_at <= now() and g.until > now()
       order by g.until desc limit 1;
      if found then v_pro := true; v_payer := uid; v_src := 'gift'; end if;
    end if;
  end if;
  -- billing state of the payer's own subscription (the partner never sees grace or the store)
  if v_pro and v_src = 'subscription' and v_payer = uid then
    select * into v_pe from public.user_entitlements ue where ue.user_id = uid;
    if found then
      v_grace := coalesce(v_pe.in_grace_period, false);
      v_grace_until := case when v_grace then v_pe.expires_at end;
      v_store := v_pe.store;
    end if;
  end if;
  -- lapsed Pro: when this couple/user has no active Pro, report the most recent past expiry (QA-F-iOS02)
  if not v_pro then
    select max(x) into v_last from (
      select c.subscription_expires_at as x where v_couple is not null and c.subscription_expires_at <= now()
      union all
      select ue.expires_at from public.user_entitlements ue
       where ue.expires_at <= now()
         and (ue.user_id = uid or ue.user_id in (select m.user_id from public.couple_members m where m.couple_id = v_couple and m.left_at is null))
      union all
      select g.until from public.pro_gifts g
       where coalesce(g.to_user, g.from_user) = uid and g.transaction_id is not null and g.opens_at <= now() and g.until <= now()
    ) q;
  end if;
  return jsonb_build_object(
    'pro', v_pro,
    'last_expired_at', v_last,
    'in_grace', v_grace,
    'grace_until', v_grace_until,
    'will_renew', v_renews is not null,
    'store', v_store,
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

revoke all on function public.get_pro_status() from public, anon;
grant execute on function public.get_pro_status() to authenticated;

-- ================================================================ call proposal expiry
alter table public.call_proposals drop constraint if exists call_proposals_status_check;
alter table public.call_proposals add constraint call_proposals_status_check
  check (status in ('pending','accepted','declined','cancelled','expired'));

create or replace function private.expire_call_proposals() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.call_proposals set status = 'expired', responded_at = coalesce(responded_at, now())
   where status = 'pending' and "at" <= now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function private.expire_call_proposals() from public, anon, authenticated;

do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping call-proposal-expiry schedule';
    return;
  end if;
  perform cron.schedule('call-proposal-expiry', '*/10 * * * *', $c$select private.expire_call_proposals()$c$);
exception when others then
  raise notice 'call-proposal-expiry scheduling skipped: %', sqlerrm;
end $$;
