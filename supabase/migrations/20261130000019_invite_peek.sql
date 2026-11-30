-- 0019: peek_invite(code) lets an invitee see who invited them before joining.
-- Same normalisation, same per-user / per-IP failure limiter as join_couple_by_code, so it cannot be used to
-- enumerate codes: every miss (unknown or expired) is logged in private.invite_attempts and counts toward RATE_LIMITED.
-- Contract: no rows = INVITE_NOT_FOUND; a row whose expires_at is in the past = INVITE_EXPIRED (a raise would roll
-- back the attempt row, so these two are signalled by the result, like join_couple_by_code's NULL).
-- Raises SELF_INVITE / ALREADY_PAIRED / UNAUTHENTICATED / RATE_LIMITED.
create or replace function public.peek_invite(p_code text)
returns table (inviter_name text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_ip text;
  v_hdr text;
  v_fail int;
  v_ip_fail int;
  tgt public.couples;
  tomb private.invite_tombstones;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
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

  select * into tgt from public.couples c where c.invite_code = v_code and c.status = 'pending';
  if not found then
    -- already consumed by the caller's own couple: nothing to show, and not a failed guess
    select * into tomb from private.invite_tombstones t where t.code = v_code;
    if found and exists (select 1 from public.couple_members m
                         where m.couple_id = tomb.couple_id and m.user_id = uid and m.left_at is null) then
      return;
    end if;
    insert into private.invite_attempts (user_id, ip) values (uid, v_ip);
    return; -- INVITE_NOT_FOUND
  end if;

  if exists (select 1 from public.couple_members m where m.couple_id = tgt.id and m.user_id = uid) then
    perform private.err('SELF_INVITE');
  end if;
  if tgt.invite_expires_at is null or tgt.invite_expires_at < now() then
    insert into private.invite_attempts (user_id, ip) values (uid, v_ip);
    return query select p.display_name, coalesce(tgt.invite_expires_at, now() - interval '1 second')
      from public.profiles p where p.id = tgt.created_by; -- INVITE_EXPIRED (expires_at in the past)
    return;
  end if;
  if exists (select 1 from public.couple_members m join public.couples c on c.id = m.couple_id
              where m.user_id = uid and m.left_at is null and c.status = 'active') then
    perform private.err('ALREADY_PAIRED');
  end if;

  return query select p.display_name, tgt.invite_expires_at from public.profiles p where p.id = tgt.created_by;
end $$;

revoke all on function public.peek_invite(text) from public, anon;
grant execute on function public.peek_invite(text) to authenticated;
