-- 0024: a Pro gift belongs to the person it was given to, not the giver.
-- to_user is set when the gift is paid (the giver's partner then). A null to_user (no partner at purchase,
-- or the recipient's account is gone) keeps following the giver, as before. payer_id / gift.from_id stay the giver.
alter table public.pro_gifts add column if not exists to_user uuid references auth.users (id) on delete set null;
create index if not exists pro_gifts_to_user_idx on public.pro_gifts (to_user);

-- best-effort backfill: the other member of the giver's couple that was active when the gift was bought
update public.pro_gifts g set to_user = (
  select o.user_id
    from public.couple_members me
    join public.couple_members o on o.couple_id = me.couple_id and o.user_id <> me.user_id
   where me.user_id = g.from_user
     and me.joined_at <= g.purchased_at and (me.left_at is null or me.left_at > g.purchased_at)
     and o.joined_at <= g.purchased_at and (o.left_at is null or o.left_at > g.purchased_at)
   order by me.joined_at desc limit 1)
where g.transaction_id is not null and g.purchased_at is not null and g.to_user is null;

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
      join public.couple_members m on m.user_id = coalesce(g.to_user, g.from_user) and m.couple_id = p_couple_id and m.left_at is null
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

create or replace function public.svc_apply_gift(p_user uuid, p_transaction_id text, p_purchased_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_opens timestamptz; v_bought timestamptz; v_couple uuid; v_to uuid;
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
  if v_couple is not null then
    -- the gift belongs to the person it was given to: the giver's partner right now
    select m.user_id into v_to from public.couple_members m
     where m.couple_id = v_couple and m.left_at is null and m.user_id <> p_user limit 1;
    update public.pro_gifts set to_user = v_to where id = v_id;
    perform private.recompute_couple_premium(v_couple);
  end if;
  return v_id;
end $$;
revoke all on function public.svc_apply_gift(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.svc_apply_gift(uuid, text, timestamptz) to service_role;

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

-- couples that currently run on a gift: recompute so the recipient's couple (not the giver's new one) holds it
select private.recompute_couple_premium(id) from public.couples where pro_source = 'gift';
