-- Pro gates / free-allowance hardening (2026-11-30)
-- 1 vault_insert already requires is_couple_premium (0002), unchanged. 2 claim_wish needs Pro.
-- 3 first free voice + free touch patterns are keyed by user, not by couple. 4 voices bucket insert needs Pro or the first voice.
-- 5 PAIR_LIMIT: 3 pairings / 30 days. 6 urgent pushes respect urgent_breaks_quiet = false.

alter table public.profiles add column if not exists first_voice_used boolean not null default false;
alter table public.profiles add column if not exists free_patterns_used int not null default 0;
update public.profiles p set first_voice_used = true
 where not p.first_voice_used and exists (select 1 from public.couple_members m where m.user_id = p.id and m.first_voice_used);
update public.profiles p set free_patterns_used = least(2, c.n)
  from (select created_by, count(*) n from public.touch_patterns group by created_by) c
 where c.created_by = p.id and p.free_patterns_used < least(2, c.n);

-- a new membership inherits the user's flag, so couple_members.first_voice_used (read by the Pro status) stays true after re-pairing
create or replace function private.inherit_first_voice() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles where id = new.user_id and first_voice_used) then new.first_voice_used := true; end if;
  return new;
end $$;
revoke all on function private.inherit_first_voice() from public, anon, authenticated;
drop trigger if exists couple_members_inherit_voice on public.couple_members;
create trigger couple_members_inherit_voice before insert on public.couple_members
  for each row execute function private.inherit_first_voice();


-- 2
create or replace function public.claim_wish(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; w public.wish_items;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  select * into w from public.wish_items where id = p_id and couple_id = v_couple;
  if not found then perform private.err('WISH_NOT_FOUND'); end if;
  if w.owner_id = uid then perform private.err('CANNOT_CLAIM_OWN'); end if;
  perform private.require_pro(v_couple, 'wish_claim'); -- Couple Pro: gift vault claim (unclaim stays free)
  insert into private.wish_claims (wish_id, claimed_by) values (p_id, uid) on conflict do nothing;
  -- deliberately no broadcast and no notification: the owner must never learn of a claim
end $$;

-- 3
create or replace function public.queue_morning_voice(p_client_id uuid, p_path text, p_duration_ms int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_deliver timestamptz; v_name text; p public.profiles;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('voice:' || uid::text, 0));
  if exists (select 1 from public.morning_voices where id = p_client_id) then
    -- the id exists: only a replay if it is the caller's own row
    if not exists (select 1 from public.morning_voices where id = p_client_id and sender_id = uid) then
      perform private.err('ID_CONFLICT');
    end if;
    return p_client_id;
  end if; -- replay
  -- Couple Pro: one free morning voice per sender, then Pro
  if exists (select 1 from public.profiles where id = uid and first_voice_used) then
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
  update public.profiles set first_voice_used = true where id = uid;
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

-- 3b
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
    if (select count(*) from public.touch_patterns where couple_id = v_couple) >= 2
       or (select free_patterns_used from public.profiles where id = uid) >= 2 then
      perform private.require_pro(v_couple, 'touch');
    end if;
    if (select count(*) from public.touch_patterns where couple_id = v_couple) >= 12 then
      perform private.err('PATTERN_LIMIT');
    end if;
    insert into public.touch_patterns (id, couple_id, created_by, name, color, pattern)
    values (p_id, v_couple, uid, v_name, p_color, p_pattern);
    -- the free allowance follows the user across couples (Pro-made patterns do not use it up)
    if not private.is_couple_premium(v_couple) then
      update public.profiles set free_patterns_used = free_patterns_used + 1 where id = uid;
    end if;
  end if;
  return p_id;
end $$;

-- 4
create or replace function private.may_upload_voice() returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_couple_premium(private.get_my_couple_id())
      or not coalesce((select p.first_voice_used from public.profiles p where p.id = (select auth.uid())), false)
$$;
revoke all on function private.may_upload_voice() from public, anon;
grant execute on function private.may_upload_voice() to authenticated;
drop policy if exists voices_obj_insert on storage.objects;
create policy voices_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'voices'
    and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and (select private.storage_uploads_today('voices')) < 30
    and (select private.may_upload_voice()));


-- 5
create or replace function public.join_couple_by_code(p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_ip text;
  v_hdr text;
  v_fail int;
  v_ip_fail int;
  tgt public.couples;
  v_owner uuid;
  tomb private.invite_tombstones;
  mine public.couples;
  v_active_other uuid;
  v_a uuid; v_b uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  -- C-19: serialise this user's attempts so the 5-guess limiter below cannot be raced by a parallel burst
  perform pg_advisory_xact_lock(hashtextextended('invite:' || uid::text, 0));
  v_hdr := nullif(current_setting('request.headers', true), '');
  if v_hdr is not null then
    begin
      v_ip := nullif(btrim(split_part(coalesce((v_hdr::json)->>'x-forwarded-for', ''), ',', 1)), '');
    exception when others then v_ip := null; end;
  end if;

  select count(*) filter (where a.user_id = uid),
         count(*) filter (where v_ip is not null and a.ip = v_ip)
    into v_fail, v_ip_fail
    from private.invite_attempts a
   where a.created_at > now() - interval '60 minutes'
     and (a.user_id = uid or (v_ip is not null and a.ip = v_ip));
  if v_fail >= 5 or v_ip_fail >= 50 then perform private.err('RATE_LIMITED'); end if;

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

  -- PAIR_LIMIT: at most 3 activated pairings per person in 30 days (pending invites do not count); raised before any write
  if (select count(*) from public.couple_members m join public.couples cc on cc.id = m.couple_id
       where m.user_id = uid and m.joined_at > now() - interval '30 days' and cc.status in ('active', 'archived')) >= 3
     or (select count(*) from public.couple_members m join public.couples cc on cc.id = m.couple_id
          where m.user_id = tgt.created_by and m.joined_at > now() - interval '30 days' and cc.status in ('active', 'archived')) >= 3 then
    perform private.err('PAIR_LIMIT');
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

-- 6
create or replace function private.notify_user(
  p_recipient uuid, p_kind text, p_title text, p_body text, p_data jsonb,
  p_collapse text default null, p_urgent boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare v_asleep boolean; v_dnw boolean; v_digest_at timestamptz; v_couple uuid; v_from uuid; v_name text;
begin
  select do_not_wake into v_dnw from public.profiles where id = p_recipient;
  if exists (select 1 from public.user_prefs up where up.user_id = p_recipient and up.prefs -> 'urgent_breaks_quiet' = 'false'::jsonb) then
    v_dnw := true; -- urgent pushes no longer break quiet hours
  end if;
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
