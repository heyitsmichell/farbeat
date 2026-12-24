-- Phase 3c, part 1: block a person and report a person or an item.
-- Block = unpair + neither can join the other's code. The blocked person is never told; they only see that the space closed.
-- Reports sit in the private schema (Supabase dashboard only). The reported person is never told, and a reported item is
-- hidden for the reporter by a restrictive read policy, so every direct read obeys it.

create table private.blocks (
  blocker_id   uuid not null references auth.users (id) on delete cascade,
  blocked_id   uuid not null references auth.users (id) on delete cascade,
  blocked_name text,                       -- as it was then: the profile is unreadable once unpaired
  couple_id    uuid not null,              -- the space they shared; no foreign key, the block outlives it
  created_at   timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index blocks_blocked_idx on private.blocks (blocked_id);

create table private.reports (
  id           uuid primary key,           -- client-generated idempotency id
  reporter_id  uuid references auth.users (id) on delete set null,
  reported_id  uuid references auth.users (id) on delete set null,
  couple_id    uuid not null,              -- no foreign key: the report outlives the space
  kind         text not null check (kind in ('person','letter','voice','doodle','memory')),
  item_id      uuid,
  reason       text check (reason in ('hurtful','intimate','minor','other')),
  note         text check (note is null or char_length(note) <= 1000),
  snapshot     jsonb,                      -- what was reported, in case it is deleted later
  bucket       text,
  object_path  text,
  created_at   timestamptz not null default now(),
  handled_at   timestamptz,                -- filled in by hand once it has been dealt with
  handled_note text,
  check ((kind = 'person') = (item_id is null))
);
create index reports_open_idx on private.reports (created_at) where handled_at is null;
create index reports_mine_idx on private.reports (reporter_id, kind, item_id);
create index reports_object_idx on private.reports (bucket, object_path) where object_path is not null;

alter table private.blocks enable row level security;
alter table private.reports enable row level security;
revoke all on private.blocks, private.reports from public, anon, authenticated;

-- ---------------------------------------------------------------- block
-- p_couple_id: the active space (this also unpairs), or one that ended and is still inside its 30 days.
create function public.block_partner(p_couple_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_other uuid; v_name text; v_status text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o.user_id into v_other
    from public.couple_members m join public.couple_members o on o.couple_id = m.couple_id and o.user_id <> uid
   where m.couple_id = p_couple_id and m.user_id = uid;
  if v_other is null then perform private.err('NOT_PAIRED'); end if;
  -- same lock order as join_couple_by_code, so a pairing cannot slip in between
  perform pg_advisory_xact_lock(hashtextextended(least(uid, v_other)::text, 0));
  perform pg_advisory_xact_lock(hashtextextended(greatest(uid, v_other)::text, 0));
  select display_name into v_name from public.profiles where id = v_other;
  insert into private.blocks (blocker_id, blocked_id, blocked_name, couple_id) values (uid, v_other, v_name, p_couple_id)
  on conflict (blocker_id, blocked_id) do update set couple_id = excluded.couple_id;
  -- Blocking someone from an older space must not end a new one with somebody else.
  select c.status::text into v_status from public.couples c
    join public.couple_members m on m.couple_id = c.id and m.user_id = uid and m.left_at is null
   where c.id = p_couple_id;
  if v_status = 'active' then perform private.unpair_user(uid); end if;
end $$;

create function public.unblock_person(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  delete from private.blocks where blocker_id = uid and blocked_id = p_user_id;
end $$;

create function public.get_my_blocks()
returns table (user_id uuid, name text, blocked_at timestamptz, couple_id uuid)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  return query select b.blocked_id, b.blocked_name, b.created_at, b.couple_id from private.blocks b
                where b.blocker_id = uid order by b.created_at desc;
end $$;

-- Same as 0025 plus the two block checks.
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
  return tgt.id;
end $$;

-- ---------------------------------------------------------------- report
create function public.report(p_id uuid, p_kind text, p_item_id uuid, p_couple_id uuid, p_reason text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_from uuid; v_snap jsonb; v_bucket text; v_path text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_id is null or p_kind is null or p_kind not in ('person','letter','voice','doodle','memory')
     or (p_kind = 'person') <> (p_item_id is null)
     or (p_reason is not null and p_reason not in ('hurtful','intimate','minor','other'))
     or char_length(coalesce(v_note, '')) > 1000 then perform private.err('INVALID_ARGS'); end if;
  perform pg_advisory_xact_lock(hashtextextended('report:' || uid::text, 0));
  if exists (select 1 from private.reports r where r.id = p_id) then
    if exists (select 1 from private.reports r where r.id = p_id and r.reporter_id = uid) then return; end if;
    perform private.err('ID_CONFLICT');
  end if;
  if (select count(*) from private.reports r where r.reporter_id = uid and r.created_at > now() - interval '24 hours') >= 20 then
    perform private.err('RATE_LIMITED');
  end if;

  if p_kind = 'person' then
    select m.couple_id, o.user_id into v_couple, v_from
      from public.couple_members m join public.couple_members o on o.couple_id = m.couple_id and o.user_id <> uid
     where m.couple_id = p_couple_id and m.user_id = uid;
  elsif p_kind = 'memory' then
    select x.couple_id, x.user_id, to_jsonb(x), 'memories', x.storage_path into v_couple, v_from, v_snap, v_bucket, v_path
      from public.memories x where x.id = p_item_id;
  elsif p_kind = 'doodle' then
    select x.couple_id, x.sender_id, to_jsonb(x), 'doodles', x.photo_path into v_couple, v_from, v_snap, v_bucket, v_path
      from public.doodles x where x.id = p_item_id and x.recipient_id = uid;
  elsif p_kind = 'voice' then
    select x.couple_id, x.sender_id, to_jsonb(x), 'voices', x.storage_path into v_couple, v_from, v_snap, v_bucket, v_path
      from public.morning_voices x where x.id = p_item_id and x.recipient_id = uid and x.deliver_after <= now() and x.superseded_at is null;
  else
    -- Only an opened letter: a report must not be a way to learn about a sealed one.
    select x.couple_id, x.author_id, to_jsonb(x) || jsonb_build_object('body', b.body, 'media_path', b.media_path)
      into v_couple, v_from, v_snap
      from public.letters x left join public.letter_bodies b on b.letter_id = x.id
     where x.id = p_item_id and x.recipient_id = uid and x.opened_at is not null;
  end if;
  if v_couple is null or v_from is null or v_from = uid
     or not exists (select 1 from public.couple_members m where m.couple_id = v_couple and m.user_id = uid) then
    perform private.err('REPORT_NOT_FOUND');
  end if;
  insert into private.reports (id, reporter_id, reported_id, couple_id, kind, item_id, reason, note, snapshot, bucket, object_path)
  values (p_id, uid, v_from, v_couple, p_kind, p_item_id, p_reason, v_note, v_snap,
          case when v_path is not null then v_bucket end, v_path);
end $$;

create function private.reported_by_me(p_kind text, p_item uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.reports r where r.reporter_id = (select auth.uid()) and r.kind = p_kind and r.item_id = p_item)
$$;
create function private.is_reported_object(p_bucket text, p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.reports r where r.bucket = p_bucket and r.object_path = p_name and r.handled_at is null)
$$;

create policy memories_reported on public.memories as restrictive for select to authenticated
  using (not private.reported_by_me('memory', id));
create policy letters_reported on public.letters as restrictive for select to authenticated
  using (not private.reported_by_me('letter', id));
create policy doodles_reported on public.doodles as restrictive for select to authenticated
  using (not private.reported_by_me('doodle', id));
create policy morning_voices_reported on public.morning_voices as restrictive for select to authenticated
  using (not private.reported_by_me('voice', id));
-- The sender can still delete the item, but its file stays until the report has been handled (or the space is purged).
create policy reported_objects_keep on storage.objects as restrictive for delete to authenticated
  using (not private.is_reported_object(bucket_id, name));

revoke all on function public.block_partner(uuid), public.unblock_person(uuid), public.get_my_blocks(),
  public.report(uuid, text, uuid, uuid, text, text), private.reported_by_me(text, uuid), private.is_reported_object(text, text) from public, anon;
grant execute on function public.block_partner(uuid), public.unblock_person(uuid), public.get_my_blocks(),
  public.report(uuid, text, uuid, uuid, text, text), private.reported_by_me(text, uuid), private.is_reported_object(text, text) to authenticated;

-- Handled reports are kept for 180 days, then deleted.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute 'select cron.schedule($1,$2,$3)'
      using 'report-housekeeping','41 4 * * *','delete from private.reports where handled_at < now() - interval ''180 days''';
  end if;
exception when others then
  raise notice 'report-housekeeping scheduling skipped: %', sqlerrm;
end $$;
