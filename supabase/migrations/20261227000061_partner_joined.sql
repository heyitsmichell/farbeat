-- "<name> joined": tell the person who made the invite that the pairing happened (QA-P2-299).
-- Not in any notify_category, so it cannot be switched off.
alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('vibe','vibe_urgent','prompt_answered','date_match','memory_added','digest',
    'entitlement_refresh','visit_live_activity','tap','heartbeat','tuck_in','letter_sent','letter_opened','weather_updated',
    'hug','touch','game_round','voice','call_proposal','doodle','ritual','trial_reminder',
    'song','focus','draw','game','listen_invite','listen_jam','listen_date','visit_planned','fund_milestone',
    'date_planned','date_reminder','date_started','video','partner_joined'));

-- Same as 0052 plus one notification for the inviter. An asleep inviter gets it when the sleep time ends.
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
  v_name text;
  v_asleep boolean;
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
  -- 0052: a block works both ways. Whoever blocked is told how to undo it; the other person only ever sees an unknown code.
  if exists (select 1 from private.blocks b where b.blocker_id = uid and b.blocked_id = tgt.created_by) then
    perform private.err('YOU_BLOCKED_THEM');
  end if;
  if exists (select 1 from private.blocks b where b.blocker_id = tgt.created_by and b.blocked_id = uid) then
    insert into private.invite_attempts (user_id, ip) values (uid, v_ip);
    return null; -- INVITE_NOT_FOUND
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
  select nullif(btrim(p.display_name), '') into v_name from public.profiles p where p.id = uid;
  v_asleep := coalesce(private.is_asleep(tgt.created_by), false);
  insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key, deliver_after)
  values (tgt.created_by, 'partner_joined',
          coalesce(v_name || ' joined', 'Your person joined') || case when v_asleep then ' while you slept' else '' end,
          'Your space is open.', jsonb_build_object('couple_id', tgt.id), false, 'partner_joined',
          case when v_asleep then private.next_sleep_end(tgt.created_by) else now() end);
  return tgt.id;
end $$;

-- ---------------------------------------------------------------- a space that ended sends nothing more (QA-P2-304)
-- Unpairing or blocking left waiting notifications in the outbox: the morning digest ("Sam left you something
-- while you slept") and retries still reached the other person. Billing rows stay.
create or replace function private.trg_drop_waiting_notifications()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notification_outbox o
   where o.sent_at is null and o.kind not in ('entitlement_refresh', 'trial_reminder')
     and o.recipient_id in (select m.user_id from public.couple_members m where m.couple_id = new.id and m.left_at is null);
  return null;
end $$;
revoke all on function private.trg_drop_waiting_notifications() from public, anon, authenticated;

drop trigger if exists couples_drop_waiting_notifications on public.couples;
create trigger couples_drop_waiting_notifications after update of status on public.couples
  for each row when (new.status = 'archived' and old.status is distinct from new.status)
  execute function private.trg_drop_waiting_notifications();
