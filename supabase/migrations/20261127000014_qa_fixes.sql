-- QA batch 1 (docs/qa/QA-ISSUES-2026-11-27.md): backend fixes.
-- QA-O15/D01, QA-A07/A08, QA-A09, QA-A10, QA-A12, QA-A06, QA-A05/A13, QA-O07 (verified, no change needed).

-- ================================================================ QA-O15 / QA-D01: invoker-rights trigger helpers
-- profiles_tz / couples_tz run private.validate_timezone() as the invoking role, which has no EXECUTE on
-- private.is_valid_timezone(). Trigger functions themselves need no EXECUTE grant, so SECURITY DEFINER fixes it.
-- Audit of every trigger on public tables: all other trigger functions are either SECURITY DEFINER already or
-- (touch_updated_at, bump_version, bump_couple_version, swipes_lww, trg_countdown_start) call no private.* helper.
alter function private.validate_timezone() security definer;
alter function private.validate_timezone() set search_path = '';
revoke all on function private.validate_timezone() from public, anon, authenticated;

-- Same class of bug in CHECK constraints (they always run as the invoker and are re-evaluated on every UPDATE,
-- e.g. heartbeats.played_at by the recipient): grant the two pure, immutable validators to authenticated.
grant execute on function private.valid_heartbeat_pattern(jsonb), private.valid_sizes(jsonb) to authenticated;

-- ================================================================ QA-A07 / QA-A08: bucket type + size rules
-- App uploads: voices = .m4a 'audio/mp4' (app/voice.tsx), doodles = .jpg 'image/jpeg' (app/doodle.tsx).
update storage.buckets set file_size_limit = 3145728,
       allowed_mime_types = array['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac']
 where id = 'voices';
update storage.buckets set file_size_limit = 5242880,
       allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp']
 where id = 'doodles';
update storage.buckets set file_size_limit = 10485760,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic']
 where id = 'memories';
update storage.buckets set file_size_limit = 2097152,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'avatars';

-- ================================================================ QA-A09: orphan upload cap (voices 30/day, doodles 60/day)
-- Counts the caller's own objects ({couple_id}/{user_id}/...) in the bucket over the last 24 h.
create or replace function private.storage_uploads_today(p_bucket text)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from storage.objects o
   where o.bucket_id = p_bucket
     and split_part(o.name, '/', 2) = (select auth.uid())::text
     and o.created_at > now() - interval '1 day'
$$;
revoke all on function private.storage_uploads_today(text) from public, anon, authenticated;
grant execute on function private.storage_uploads_today(text) to authenticated;

drop policy if exists voices_obj_insert on storage.objects;
create policy voices_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'voices'
    and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and (select private.storage_uploads_today('voices')) < 30);
drop policy if exists doodles_obj_insert on storage.objects;
create policy doodles_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'doodles'
    and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and (select private.storage_uploads_today('doodles')) < 60);

-- ================================================================ QA-A10: invite limiter keyed on the user
-- 5 failed codes / 60 min lock only that user; the IP is a backstop at 50 failures / 60 min (shared Wi-Fi, CGNAT).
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
create index if not exists invite_attempts_created_idx on private.invite_attempts (created_at);

-- ================================================================ QA-A12: private-table RLS + rls_auto_enable
-- Deny-all (no policies). SECURITY DEFINER owners (table owner) bypass RLS, so RPCs are unaffected.
alter table private.invite_attempts enable row level security;
alter table private.invite_tombstones enable row level security;
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end $$;

-- ================================================================ QA-A06: make cron -> edge function failures visible
-- pg_net is async: call_edge_function records the request id, and a 10-minute cron job scans
-- net._http_response for non-2xx / timeouts / errors into private.job_failures (and raises a WARNING).
create table if not exists private.edge_calls (
  request_id bigint primary key,
  fn         text not null,
  called_at  timestamptz not null default now()
);
create index if not exists edge_calls_called_idx on private.edge_calls (called_at);
create table if not exists private.job_failures (
  id          bigint generated always as identity primary key,
  request_id  bigint unique,
  fn          text,
  status_code int,
  timed_out   boolean not null default false,
  error_msg   text,
  response_at timestamptz,
  recorded_at timestamptz not null default now()
);
create index if not exists job_failures_recorded_idx on private.job_failures (recorded_at desc);
alter table private.edge_calls enable row level security;
alter table private.job_failures enable row level security;
revoke all on private.edge_calls, private.job_failures from public, anon, authenticated;

create or replace function private.call_edge_function(p_fn text, p_body jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text; v_id bigint;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    return;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'cron_secret';
  if v_url is null or v_secret is null then return; end if;
  v_id := net.http_post(
    url := v_url || '/functions/v1/' || p_fn,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    body := p_body,
    timeout_milliseconds := 5000);
  if v_id is not null then
    insert into private.edge_calls (request_id, fn) values (v_id, p_fn) on conflict (request_id) do nothing;
  end if;
end $$;
revoke all on function private.call_edge_function(text, jsonb) from public, anon, authenticated;

-- Pure capture step (testable without pg_net): records one response if it is a failure. Returns true if recorded.
create or replace function private.record_edge_failure(p_request_id bigint, p_status int, p_timed_out boolean,
                                                       p_error text, p_at timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_status between 200 and 299 and not coalesce(p_timed_out, false) and p_error is null then
    return false;
  end if;
  insert into private.job_failures (request_id, fn, status_code, timed_out, error_msg, response_at)
  values (p_request_id, (select c.fn from private.edge_calls c where c.request_id = p_request_id),
          p_status, coalesce(p_timed_out, false), left(p_error, 500), p_at)
  on conflict (request_id) do nothing;
  return found;
end $$;

create or replace function private.scan_edge_failures(p_window interval default interval '15 minutes')
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  if to_regclass('net._http_response') is not null then
    for r in execute
      'select id, status_code, timed_out, error_msg, created from net._http_response where created > now() - $1'
      using p_window
    loop
      if private.record_edge_failure(r.id, r.status_code, r.timed_out, r.error_msg, r.created) then
        n := n + 1;
      end if;
    end loop;
  end if;
  if n > 0 then
    raise warning 'edge function failures recorded: % (see private.job_failures)', n;
  end if;
  delete from private.edge_calls where called_at < now() - interval '2 days';
  delete from private.job_failures where recorded_at < now() - interval '30 days';
  return n;
end $$;
revoke all on function private.record_edge_failure(bigint, int, boolean, text, timestamptz),
  private.scan_edge_failures(interval) from public, anon, authenticated;

do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping edge-failure-scan schedule';
    return;
  end if;
  perform cron.schedule('edge-failure-scan', '*/10 * * * *', $c$select private.scan_edge_failures()$c$);
exception when others then
  raise notice 'edge-failure-scan scheduling skipped: %', sqlerrm;
end $$;

-- ================================================================ QA-A05 / QA-A13: purge
-- Archived couples are purged after 30 days, or immediately once no member row remains (both accounts deleted;
-- couple_members cascades on auth.users delete). Dependents (incl. invite_tombstones) cascade via FKs.
create or replace function public.svc_purge_archived_couples()
returns table (couple_id uuid)
language sql security definer set search_path = '' as $$
  delete from public.couples c
   where c.status = 'archived'
     and (c.archived_at < now() - interval '30 days'
          or not exists (select 1 from public.couple_members m where m.couple_id = c.id))
  returning c.id
$$;
revoke all on function public.svc_purge_archived_couples() from public, anon, authenticated;
grant execute on function public.svc_purge_archived_couples() to service_role;

-- QA-O07: push_tokens_all (for all, user_id = auth.uid()) + grant delete already allow owner delete; covered by tests.

-- ================================================================ time-zone follow pref (QA fix batch 2A)
-- Adds the boolean 'follow_tz' (follow the phone's time zone automatically) to the set_my_prefs allow-list.
create or replace function public.set_my_prefs(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  cur jsonb; k text; v jsonb; clean_arr jsonb; item jsonb;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p is null or jsonb_typeof(p) <> 'object' then perform private.err('INVALID_PREFS'); end if;
  if octet_length(p::text) > 4096 then perform private.err('PREFS_TOO_LARGE'); end if;
  insert into public.user_prefs (user_id) values (uid) on conflict (user_id) do nothing;
  select prefs into cur from public.user_prefs where user_id = uid for update;
  for k, v in select * from jsonb_each(p) loop
    if k not in ('look', 'calm', 'bedtime_look', 'follow_tz', 'digest_seen_at', 'tips_dismissed') then continue; end if;
    if jsonb_typeof(v) = 'null' then cur := cur - k; continue; end if;
    if k = 'look' then
      if jsonb_typeof(v) = 'string' and (v #>> '{}') in ('system', 'light', 'dusk', 'midnight') then cur := cur || jsonb_build_object(k, v); end if;
    elsif k in ('calm', 'bedtime_look', 'follow_tz') then
      if jsonb_typeof(v) = 'boolean' then cur := cur || jsonb_build_object(k, v); end if;
    elsif k = 'digest_seen_at' then
      if jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$' then cur := cur || jsonb_build_object(k, v); end if;
    elsif k = 'tips_dismissed' then
      if jsonb_typeof(v) = 'array' then
        clean_arr := '[]'::jsonb;
        for item in select * from jsonb_array_elements(v) loop
          exit when jsonb_array_length(clean_arr) >= 20;
          if jsonb_typeof(item) = 'string' and char_length(item #>> '{}') between 1 and 40 then clean_arr := clean_arr || jsonb_build_array(item); end if;
        end loop;
        cur := cur || jsonb_build_object(k, clean_arr);
      end if;
    end if;
  end loop;
  update public.user_prefs set prefs = cur, updated_at = now() where user_id = uid;
  return cur;
end $$;
