-- RPCs, triggers, outbox, broadcast, premium recompute.

-- ---------------------------------------------------------------- invite code
create or replace function private.generate_invite_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- 31 symbols
  result text := '';
  b bytea;
  i int := 0;
begin
  while char_length(result) < 6 loop
    b := extensions.gen_random_bytes(16);
    i := 0;
    while i < 16 and char_length(result) < 6 loop
      -- rejection sampling: 248 = 31 * 8, avoids modulo bias
      if get_byte(b, i) < 248 then
        result := result || substr(alphabet, (get_byte(b, i) % 31) + 1, 1);
      end if;
      i := i + 1;
    end loop;
  end loop;
  return result;
end $$;

-- ---------------------------------------------------------------- broadcast
create or replace function private.broadcast(p_couple_id uuid, p_event text, p_payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    perform realtime.send(p_payload, p_event, 'couple:' || p_couple_id::text, true);
  end if;
exception when others then
  raise warning 'broadcast failed: %', sqlerrm; -- never block a write on realtime
end $$;

-- ---------------------------------------------------------------- premium
create or replace function private.recompute_couple_premium(p_couple_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.couples;
  v_user uuid; v_exp timestamptz; v_found boolean := false;
begin
  select * into c from public.couples where id = p_couple_id for update;
  if not found then return; end if;
  if c.status = 'active' then
    select e.user_id, e.expires_at into v_user, v_exp
    from public.couple_members m
    join public.user_entitlements e on e.user_id = m.user_id
    where m.couple_id = p_couple_id and m.left_at is null
      and e.is_active and (e.expires_at is null or e.expires_at > now())
    order by e.expires_at desc nulls first
    limit 1;
    v_found := found;
  end if;
  if v_found then
    update public.couples set is_premium = true, subscribed_by_user_id = v_user, subscription_expires_at = v_exp
    where id = p_couple_id
      and (is_premium is distinct from true or subscribed_by_user_id is distinct from v_user
           or subscription_expires_at is distinct from v_exp);
  else
    update public.couples set is_premium = false, subscribed_by_user_id = null, subscription_expires_at = null
    where id = p_couple_id
      and (is_premium or subscribed_by_user_id is not null or subscription_expires_at is not null);
  end if;
end $$;

create or replace function private.trg_entitlement_recompute()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_couple uuid;
begin
  select m.couple_id into v_couple from public.couple_members m
  where m.user_id = new.user_id and m.left_at is null;
  if v_couple is not null then perform private.recompute_couple_premium(v_couple); end if;
  return new;
end $$;
create trigger user_entitlements_recompute after insert or update on public.user_entitlements
  for each row execute function private.trg_entitlement_recompute();

create or replace function private.trg_member_recompute()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.recompute_couple_premium(new.couple_id);
  return new;
end $$;
create trigger couple_members_recompute after insert or update of left_at on public.couple_members
  for each row execute function private.trg_member_recompute();

create or replace function private.trg_couple_broadcast()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.is_premium is distinct from old.is_premium
     or new.subscribed_by_user_id is distinct from old.subscribed_by_user_id
     or new.subscription_expires_at is distinct from old.subscription_expires_at then
    perform private.broadcast(new.id, 'entitlement_changed', jsonb_build_object(
      'is_premium', new.is_premium, 'subscribed_by_user_id', new.subscribed_by_user_id,
      'subscription_expires_at', new.subscription_expires_at));
  end if;
  if new.next_visit_at is distinct from old.next_visit_at or new.reunion_title is distinct from old.reunion_title then
    perform private.broadcast(new.id, 'couple_updated', jsonb_build_object(
      'next_visit_at', new.next_visit_at, 'reunion_title', new.reunion_title));
  end if;
  return new;
end $$;
create trigger couples_broadcast after update on public.couples
  for each row execute function private.trg_couple_broadcast();

-- ---------------------------------------------------------------- notifications
-- is the user inside their sleep window right now (their own timezone)?
create or replace function private.is_asleep(p_user uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles; lt time;
begin
  select * into p from public.profiles where id = p_user;
  if not found or p.sleep_start = p.sleep_end then return false; end if;
  lt := (now() at time zone p.timezone)::time;
  if p.sleep_start < p.sleep_end then
    return lt >= p.sleep_start and lt < p.sleep_end;
  end if;
  return lt >= p.sleep_start or lt < p.sleep_end; -- wraps midnight
end $$;

create or replace function private.next_sleep_end(p_user uuid)
returns timestamptz language plpgsql stable security definer set search_path = '' as $$
declare p public.profiles; local_now timestamp; target timestamp;
begin
  select * into p from public.profiles where id = p_user;
  local_now := now() at time zone p.timezone;
  target := local_now::date + p.sleep_end;
  if target <= local_now then target := target + interval '1 day'; end if;
  return target at time zone p.timezone;
end $$;

-- doc 02 §7.1: awake or urgent -> alert now; asleep -> silent now + one digest at sleep_end
create or replace function private.notify_user(
  p_recipient uuid, p_kind text, p_title text, p_body text, p_data jsonb,
  p_collapse text default null, p_urgent boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare v_asleep boolean; v_dnw boolean; v_digest_at timestamptz;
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
      insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key, deliver_after)
      values (p_recipient, 'digest', 'Good morning', 'Your partner sent you something while you slept.',
              jsonb_build_object('digest', true), false, 'digest', v_digest_at);
    end if;
  end if;
end $$;

create or replace function private.partner_of(p_couple uuid, p_user uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select user_id from public.couple_members
  where couple_id = p_couple and user_id <> p_user and left_at is null limit 1
$$;

create or replace function private.trg_vibe_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_to uuid; v_name text; v_body text;
begin
  perform private.broadcast(new.couple_id, 'vibe', jsonb_build_object(
    'user_id', new.user_id, 'vibe', new.vibe, 'note', new.note, 'created_at', new.created_at));
  v_to := private.partner_of(new.couple_id, new.user_id);
  if v_to is null then return new; end if;
  select coalesce(display_name, 'Your partner') into v_name from public.profiles where id = new.user_id;
  v_body := case new.vibe
    when 'missing_you' then 'is missing you'
    when 'busy' then 'is busy right now'
    when 'need_a_hug' then 'needs a hug'
    when 'ready_to_call' then 'is ready to call'
    else 'is sleeping' end;
  perform private.notify_user(v_to,
    case when new.vibe = 'ready_to_call' then 'vibe_urgent' else 'vibe' end,
    v_name, v_name || ' ' || v_body,
    jsonb_build_object('couple_id', new.couple_id, 'vibe', new.vibe, 'user_id', new.user_id),
    'vibe', new.vibe = 'ready_to_call');
  return new;
end $$;
create trigger vibe_checkins_after_insert after insert on public.vibe_checkins
  for each row execute function private.trg_vibe_after_insert();

create or replace function private.trg_response_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_to uuid; v_name text;
begin
  perform private.broadcast(new.couple_id, 'prompt_answered',
    jsonb_build_object('couple_prompt_id', new.couple_prompt_id, 'user_id', new.user_id));
  v_to := private.partner_of(new.couple_id, new.user_id);
  if v_to is not null then
    select coalesce(display_name, 'Your partner') into v_name from public.profiles where id = new.user_id;
    perform private.notify_user(v_to, 'prompt_answered', v_name, v_name || ' answered today''s question',
      jsonb_build_object('couple_id', new.couple_id, 'couple_prompt_id', new.couple_prompt_id), 'prompt');
  end if;
  return new;
end $$;
create trigger prompt_responses_after_insert after insert on public.prompt_responses
  for each row execute function private.trg_response_after_insert();

create or replace function private.trg_memory_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_to uuid; v_name text;
begin
  v_to := private.partner_of(new.couple_id, new.user_id);
  if v_to is not null then
    select coalesce(display_name, 'Your partner') into v_name from public.profiles where id = new.user_id;
    perform private.notify_user(v_to, 'memory_added', v_name, v_name || ' added a memory',
      jsonb_build_object('couple_id', new.couple_id, 'memory_id', new.id), 'memory');
  end if;
  return new;
end $$;
create trigger memories_after_insert after insert on public.memories
  for each row execute function private.trg_memory_after_insert();

-- ---------------------------------------------------------------- swipes -> matches
create or replace function private.trg_swipe_match()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r public.date_matches;
begin
  if new.liked and exists (
       select 1 from public.date_swipes s
       where s.couple_id = new.couple_id and s.card_id = new.card_id
         and s.user_id <> new.user_id and s.liked) then
    insert into public.date_matches (couple_id, card_id) values (new.couple_id, new.card_id)
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger date_swipes_match after insert or update of liked on public.date_swipes
  for each row execute function private.trg_swipe_match();

create or replace function private.trg_match_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare m record; v_title text;
begin
  perform private.broadcast(new.couple_id, 'date_match', jsonb_build_object('card_id', new.card_id));
  select title into v_title from public.date_cards where id = new.card_id;
  for m in select user_id from public.couple_members where couple_id = new.couple_id and left_at is null loop
    perform private.notify_user(m.user_id, 'date_match', 'It''s a match',
      'You both liked: ' || coalesce(v_title, 'a date idea'),
      jsonb_build_object('couple_id', new.couple_id, 'card_id', new.card_id), 'match');
  end loop;
  return new;
end $$;
create trigger date_matches_after_insert after insert on public.date_matches
  for each row execute function private.trg_match_after_insert();

-- ---------------------------------------------------------------- pairing RPCs
create or replace function private.err(p_code text)
returns void language plpgsql set search_path = '' as $$
begin raise exception using errcode = 'P0001', message = p_code; end $$;

create or replace function public.create_invite()
returns table (couple_id uuid, invite_code text, invite_expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  c public.couples;
  v_tz text;
  v_code text;
  tries int := 0;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select cc.* into c from public.couple_members m join public.couples cc on cc.id = m.couple_id
   where m.user_id = uid and m.left_at is null and cc.status in ('pending', 'active');
  if found then
    if c.status = 'active' then perform private.err('ALREADY_PAIRED'); end if;
    if c.invite_expires_at > now() then
      return query select c.id, c.invite_code, c.invite_expires_at; return;
    end if;
    return query select * from public.rotate_invite(); return;
  end if;
  select timezone into v_tz from public.profiles where id = uid;
  loop
    begin
      v_code := private.generate_invite_code();
      insert into public.couples (status, invite_code, invite_expires_at, created_by, anchor_timezone)
      values ('pending', v_code, now() + interval '24 hours', uid, coalesce(v_tz, 'UTC'))
      returning * into c;
      exit;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 10 then raise; end if;
    end;
  end loop;
  insert into public.couple_members (couple_id, user_id, role) values (c.id, uid, 'owner');
  return query select c.id, c.invite_code, c.invite_expires_at;
end $$;

create or replace function public.rotate_invite()
returns table (couple_id uuid, invite_code text, invite_expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  c public.couples;
  tries int := 0;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select cc.* into c from public.couple_members m join public.couples cc on cc.id = m.couple_id
   where m.user_id = uid and m.left_at is null and m.role = 'owner' and cc.status = 'pending' for update of cc;
  if not found then perform private.err('NOT_PENDING_OWNER'); end if;
  loop
    begin
      update public.couples set invite_code = private.generate_invite_code(),
             invite_expires_at = now() + interval '24 hours'
       where id = c.id returning * into c;
      exit;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 10 then raise; end if;
    end;
  end loop;
  return query select c.id, c.invite_code, c.invite_expires_at;
end $$;

-- NOTE: INVITE_NOT_FOUND / INVITE_EXPIRED cannot be both logged and raised in one transaction
-- (the raise would roll the attempt log back), so these two return NULL after logging.
-- All other errors are raised as P0001 codes.
create or replace function public.join_couple_by_code(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_ip text;
  v_hdr text;
  v_fail int;
  tgt public.couples;
  v_owner uuid;
  tomb private.invite_tombstones;
  mine public.couples;
  v_active_other uuid;
  v_a uuid; v_b uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_hdr := nullif(current_setting('request.headers', true), '');
  if v_hdr is not null then
    begin
      v_ip := nullif(btrim(split_part(coalesce((v_hdr::json)->>'x-forwarded-for', ''), ',', 1)), '');
    exception when others then v_ip := null; end;
  end if;

  select count(*) into v_fail from private.invite_attempts a
   where a.created_at > now() - interval '60 minutes'
     and (a.user_id = uid or (v_ip is not null and a.ip = v_ip));
  if v_fail >= 5 then perform private.err('RATE_LIMITED'); end if;

  -- pre-lookup to learn the owner for lock ordering
  select * into tgt from public.couples where invite_code = v_code and status = 'pending';
  if found then v_owner := tgt.created_by;
  else
    select * into tomb from private.invite_tombstones where code = v_code;
    if found then v_owner := tomb.owner_id; end if;
  end if;

  if v_owner is not null then
    v_a := least(uid, v_owner); v_b := greatest(uid, v_owner);
    perform pg_advisory_xact_lock(hashtextextended(v_a::text, 0));
    if v_b <> v_a then perform pg_advisory_xact_lock(hashtextextended(v_b::text, 0)); end if;
  end if;

  select * into tgt from public.couples where invite_code = v_code and status = 'pending' for update;
  if not found then
    -- idempotent resolution: code already consumed and the caller is in that couple
    select * into tomb from private.invite_tombstones where code = v_code;
    if found and exists (select 1 from public.couple_members m
                         where m.couple_id = tomb.couple_id and m.user_id = uid and m.left_at is null) then
      return tomb.couple_id;
    end if;
    insert into private.invite_attempts (user_id, ip) values (uid, v_ip);
    return null; -- INVITE_NOT_FOUND
  end if;

  if exists (select 1 from public.couple_members m where m.couple_id = tgt.id and m.user_id = uid) then
    perform private.err('SELF_INVITE');
  end if;
  if tgt.invite_expires_at is null or tgt.invite_expires_at < now() then
    insert into private.invite_attempts (user_id, ip) values (uid, v_ip);
    return null; -- INVITE_EXPIRED
  end if;
  if (select count(*) from public.couple_members m where m.couple_id = tgt.id and m.left_at is null) >= 2 then
    perform private.err('COUPLE_FULL');
  end if;

  select cc.* into mine from public.couple_members m join public.couples cc on cc.id = m.couple_id
   where m.user_id = uid and m.left_at is null and cc.status in ('pending', 'active');
  if found then
    if mine.status = 'active' then perform private.err('ALREADY_PAIRED'); end if;
    if mine.invite_code is not null then
      insert into private.invite_tombstones (code, couple_id, owner_id) values (mine.invite_code, tgt.id, uid)
      on conflict (code) do update set couple_id = excluded.couple_id, owner_id = excluded.owner_id, created_at = now();
    end if;
    delete from public.couples where id = mine.id; -- cascades members
  end if;

  insert into public.couple_members (couple_id, user_id, role) values (tgt.id, uid, 'partner');
  insert into private.invite_tombstones (code, couple_id, owner_id) values (tgt.invite_code, tgt.id, tgt.created_by)
  on conflict (code) do update set couple_id = excluded.couple_id, owner_id = excluded.owner_id, created_at = now();
  update public.couples set status = 'active', invite_code = null, invite_expires_at = null where id = tgt.id;
  perform private.recompute_couple_premium(tgt.id);
  return tgt.id;
end $$;

create or replace function private.unpair_user(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.couples;
begin
  select cc.* into c from public.couple_members m join public.couples cc on cc.id = m.couple_id
   where m.user_id = p_user and m.left_at is null and cc.status in ('pending', 'active') for update of cc;
  if not found then return; end if;
  if c.status = 'pending' then
    delete from public.couples where id = c.id;
    return;
  end if;
  update public.couples set status = 'archived', archived_at = now(), invite_code = null, invite_expires_at = null,
         is_premium = false, subscribed_by_user_id = null, subscription_expires_at = null
   where id = c.id;
  update public.couple_members set left_at = now() where couple_id = c.id and left_at is null;
end $$;

create or replace function public.unpair_couple()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if (select private.get_my_couple_id()) is null then perform private.err('NOT_IN_COUPLE'); end if;
  perform private.unpair_user(uid);
end $$;

-- ---------------------------------------------------------------- prompts
create or replace function public.ensure_today_prompt()
returns table (couple_prompt_id uuid, prompt_date date, prompt_id uuid, body text)
language plpgsql security definer set search_path = '' as $$
declare
  v_couple uuid := (select private.get_my_couple_id());
  c public.couples;
  v_date date;
  v_pick uuid; v_cycle int;
begin
  if v_couple is null then perform private.err('NOT_IN_COUPLE'); end if;
  select * into c from public.couples where id = v_couple;
  if c.status <> 'active' then perform private.err('NOT_PAIRED'); end if;
  v_date := (now() at time zone c.anchor_timezone)::date;
  perform pg_advisory_xact_lock(hashtextextended('prompt:' || v_couple::text, 0));

  if not exists (select 1 from public.couple_prompts cp where cp.couple_id = v_couple and cp.prompt_date = v_date) then
    -- 1) a prompt never assigned to this couple
    select dp.id into v_pick from public.daily_prompts dp
     where not exists (select 1 from public.couple_prompts cp where cp.couple_id = v_couple and cp.prompt_id = dp.id)
     order by random() limit 1;
    v_cycle := 1;
    if v_pick is null then
      -- 2) catalog exhausted: least recently used, next cycle
      select dp.id, coalesce(max(cp.cycle), 0) + 1 into v_pick, v_cycle
        from public.daily_prompts dp
        join public.couple_prompts cp on cp.prompt_id = dp.id and cp.couple_id = v_couple
       group by dp.id order by max(cp.prompt_date) asc limit 1;
    end if;
    if v_pick is null then perform private.err('NO_PROMPTS'); end if;
    insert into public.couple_prompts (couple_id, prompt_id, prompt_date, cycle)
    values (v_couple, v_pick, v_date, v_cycle) on conflict do nothing;
  end if;

  return query
    select cp.id, cp.prompt_date, cp.prompt_id, dp.body
    from public.couple_prompts cp join public.daily_prompts dp on dp.id = cp.prompt_id
    where cp.couple_id = v_couple and cp.prompt_date = v_date;
end $$;

create or replace function public.refresh_my_entitlement_request()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if exists (select 1 from public.notification_outbox o
             where o.recipient_id = uid and o.kind = 'entitlement_refresh' and o.sent_at is null) then
    return;
  end if;
  insert into public.notification_outbox (recipient_id, kind, payload, silent)
  values (uid, 'entitlement_refresh', jsonb_build_object('user_id', uid), true);
end $$;

-- ---------------------------------------------------------------- service-role RPCs
create or replace function public.svc_apply_entitlement(
  p_user_id uuid, p_is_active boolean, p_expires_at timestamptz, p_product_id text,
  p_store text, p_period_type text, p_in_grace boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_couple uuid;
begin
  insert into public.user_entitlements (user_id, is_active, expires_at, product_id, store, period_type, in_grace_period, updated_at)
  values (p_user_id, p_is_active, p_expires_at, p_product_id, p_store, p_period_type, coalesce(p_in_grace, false), now())
  on conflict (user_id) do update set is_active = excluded.is_active, expires_at = excluded.expires_at,
    product_id = excluded.product_id, store = excluded.store, period_type = excluded.period_type,
    in_grace_period = excluded.in_grace_period, updated_at = now();
  select m.couple_id into v_couple from public.couple_members m where m.user_id = p_user_id and m.left_at is null;
  if v_couple is not null then perform private.recompute_couple_premium(v_couple); end if;
end $$;

create or replace function public.svc_record_webhook_event(
  p_event_id text, p_type text, p_app_user_id text, p_environment text, p_payload jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare v_status text; v_n int;
begin
  insert into public.revenuecat_webhook_events (event_id, type, app_user_id, environment, payload)
  values (p_event_id, p_type, p_app_user_id, p_environment, p_payload)
  on conflict (event_id) do nothing;
  get diagnostics v_n = row_count;
  if v_n = 1 then return 'new'; end if;
  select status into v_status from public.revenuecat_webhook_events where event_id = p_event_id;
  return case when v_status = 'processed' then 'duplicate_processed' else 'retry' end;
end $$;

create or replace function public.svc_mark_webhook_event(p_event_id text, p_status text, p_error text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('processed', 'failed') then
    raise exception 'invalid status %', p_status using errcode = '22023';
  end if;
  update public.revenuecat_webhook_events set
    status = p_status,
    attempts = attempts + case when p_status = 'failed' then 1 else 0 end,
    last_error = case when p_status = 'failed' then p_error else null end,
    processed_at = case when p_status = 'processed' then now() else processed_at end
  where event_id = p_event_id;
end $$;

create or replace function public.svc_pending_webhook_events(p_limit int)
returns setof public.revenuecat_webhook_events
language sql security definer set search_path = '' as $$
  select * from public.revenuecat_webhook_events e
  where (e.status = 'failed' and e.attempts < 8)
     or (e.status = 'received' and e.received_at < now() - interval '2 minutes')
  order by e.received_at limit greatest(p_limit, 0)
$$;

create or replace function public.svc_claim_due_notifications(p_limit int)
returns table (id uuid, recipient_id uuid, tokens text[], title text, body text, data jsonb, silent boolean, collapse_key text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with sel as (
    select o.id from public.notification_outbox o
    where o.sent_at is null and o.deliver_after <= now()
      and o.kind <> 'entitlement_refresh'
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
    order by o.deliver_after
    limit greatest(p_limit, 0)
    for update skip locked
  ), upd as (
    update public.notification_outbox o set claimed_at = now()
    from sel where o.id = sel.id
    returning o.id, o.recipient_id, o.kind, o.title, o.body, o.payload, o.silent, o.collapse_key
  )
  select u.id, u.recipient_id,
         coalesce((select array_agg(t.token) from public.push_tokens t where t.user_id = u.recipient_id), '{}'::text[]),
         u.title, u.body,
         u.payload || jsonb_build_object('kind', u.kind),
         u.silent, u.collapse_key
  from upd u;
end $$;

create or replace function public.svc_mark_notifications_sent(p_ids uuid[])
returns void language sql security definer set search_path = '' as $$
  update public.notification_outbox set sent_at = now() where id = any (p_ids)
$$;

create or replace function public.svc_claim_entitlement_refreshes(p_limit int)
returns table (id uuid, recipient_id uuid)
language sql security definer set search_path = '' as $$
  with sel as (
    select o.id from public.notification_outbox o
    where o.kind = 'entitlement_refresh' and o.sent_at is null
    order by o.created_at limit greatest(p_limit, 0)
    for update skip locked
  )
  update public.notification_outbox o set sent_at = now(), claimed_at = now()
  from sel where o.id = sel.id
  returning o.id, o.recipient_id
$$;

create or replace function public.svc_delete_user_content(p_user_id uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare v_paths text[];
begin
  select coalesce(array_agg(distinct p), '{}') into v_paths from (
    select 'memories/' || m.storage_path as p from public.memories m
      where m.user_id = p_user_id and m.storage_path is not null
    union all
    select pr.bucket || '/' || pr.name from (
      select o.bucket_id as bucket, o.name from storage.objects o
      where (o.bucket_id = 'memories' and (storage.foldername(o.name))[2] = p_user_id::text)
         or (o.bucket_id = 'avatars' and (storage.foldername(o.name))[1] = p_user_id::text)) pr
    union all
    select 'avatars/' || pf.avatar_path from public.profiles pf
      where pf.id = p_user_id and pf.avatar_path is not null
  ) s;
  perform private.unpair_user(p_user_id);
  delete from public.vibe_checkins    where user_id = p_user_id;
  delete from public.prompt_responses where user_id = p_user_id;
  delete from public.date_swipes      where user_id = p_user_id;
  delete from public.vault_items      where created_by = p_user_id;
  delete from public.memories         where user_id = p_user_id;
  delete from public.push_tokens      where user_id = p_user_id;
  update public.profiles set avatar_path = null where id = p_user_id;
  return v_paths;
end $$;

create or replace function public.svc_purge_archived_couples()
returns table (couple_id uuid)
language sql security definer set search_path = '' as $$
  delete from public.couples c
  where c.status = 'archived' and c.archived_at < now() - interval '30 days'
  returning c.id
$$;

-- Live Activity start at T-8h (called by pg_cron, see cron migration)
create or replace function private.enqueue_visit_live_activities()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; v_key text;
begin
  for r in select c.id, c.next_visit_at, c.reunion_title from public.couples c
           where c.status = 'active' and c.next_visit_at is not null
             and c.next_visit_at > now() and c.next_visit_at <= now() + interval '8 hours' loop
    v_key := 'visit:' || r.id::text || ':' || extract(epoch from r.next_visit_at)::bigint::text;
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    select m.user_id, 'visit_live_activity',
           jsonb_build_object('name', 'VisitLiveActivity', 'event', 'start', 'url', 'farbeat://visit',
             'props', jsonb_build_object('title', coalesce(r.reunion_title, 'Reunion'),
                                         'arrivalAt', r.next_visit_at)),
           true, v_key
    from public.couple_members m
    where m.couple_id = r.id and m.left_at is null
      and not exists (select 1 from public.notification_outbox o
                      where o.recipient_id = m.user_id and o.collapse_key = v_key);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- function grants
revoke all on function
  public.create_invite(), public.rotate_invite(), public.join_couple_by_code(text),
  public.unpair_couple(), public.ensure_today_prompt(), public.refresh_my_entitlement_request()
  from public, anon;
grant execute on function
  public.create_invite(), public.rotate_invite(), public.join_couple_by_code(text),
  public.unpair_couple(), public.ensure_today_prompt(), public.refresh_my_entitlement_request()
  to authenticated;

revoke all on function
  public.svc_apply_entitlement(uuid, boolean, timestamptz, text, text, text, boolean),
  public.svc_record_webhook_event(text, text, text, text, jsonb),
  public.svc_mark_webhook_event(text, text, text),
  public.svc_pending_webhook_events(int),
  public.svc_claim_due_notifications(int),
  public.svc_mark_notifications_sent(uuid[]),
  public.svc_claim_entitlement_refreshes(int),
  public.svc_delete_user_content(uuid),
  public.svc_purge_archived_couples()
  from public, anon, authenticated;
grant execute on function
  public.svc_apply_entitlement(uuid, boolean, timestamptz, text, text, text, boolean),
  public.svc_record_webhook_event(text, text, text, text, jsonb),
  public.svc_mark_webhook_event(text, text, text),
  public.svc_pending_webhook_events(int),
  public.svc_claim_due_notifications(int),
  public.svc_mark_notifications_sent(uuid[]),
  public.svc_claim_entitlement_refreshes(int),
  public.svc_delete_user_content(uuid),
  public.svc_purge_archived_couples()
  to service_role;

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function
  private.get_my_couple_id(), private.get_my_readable_couple_ids(), private.is_couple_premium(uuid),
  private.has_answered(uuid), private.partner_has_answered(uuid), private.partner_id(),
  private.prompt_open(uuid)
  to authenticated;
