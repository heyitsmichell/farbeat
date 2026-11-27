-- Phase 2 "Feel each other": felt receipts, presence preference, prompt-answer reactions,
-- hug kind for taps, "days we touched" counter. Spec: docs/IMPROVEMENT-PLAN-2026-11-26.md Phase 2.
-- No streaks, no loss/decay (ADR-013). All client writes go through RPCs.

-- ---------------------------------------------------------------- outbox kind: hug
alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('vibe','vibe_urgent','prompt_answered','date_match','memory_added','digest',
                  'entitlement_refresh','visit_live_activity',
                  'tap','heartbeat','tuck_in','letter_sent','letter_opened','weather_updated',
                  'hug'));

-- ---------------------------------------------------------------- profile flags (owner-writable)
alter table public.profiles
  add column share_felt_receipts boolean not null default true,
  add column share_presence      boolean not null default true;
grant update (share_felt_receipts, share_presence) on public.profiles to authenticated;
-- partner can read them through the existing profiles_select policy (self + partner)

-- ---------------------------------------------------------------- felt receipts + hug kind
alter table public.taps       add column felt_at timestamptz;
alter table public.heartbeats add column felt_at timestamptz;   -- written only by ack_felt
alter table public.taps       add column kind text not null default 'heart'
  check (kind in ('heart','hug'));

-- ---------------------------------------------------------------- reactions on prompt answers
create table public.prompt_reactions (
  id               uuid primary key default gen_random_uuid(),
  couple_id        uuid not null references public.couples (id) on delete cascade,
  couple_prompt_id uuid not null,
  response_id      uuid not null references public.prompt_responses (id) on delete cascade,
  reactor_id       uuid not null references auth.users (id) on delete cascade,
  reaction         text not null check (reaction in ('heart','laugh','hug','wow','fire')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (response_id, reactor_id)
);
create index prompt_reactions_couple_idx on public.prompt_reactions (couple_id, created_at desc);
create index prompt_reactions_prompt_idx on public.prompt_reactions (couple_prompt_id);

revoke all on public.prompt_reactions from anon, authenticated;
grant select on public.prompt_reactions to authenticated;
grant all on public.prompt_reactions to service_role;
alter table public.prompt_reactions enable row level security;
create policy prompt_reactions_select on public.prompt_reactions for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));

-- ---------------------------------------------------------------- days we touched (permanent day ledger)
create table private.interaction_days (
  couple_id uuid not null references public.couples (id) on delete cascade,
  day       date not null,                       -- calendar day in couples.anchor_timezone
  primary key (couple_id, day)
);
revoke all on private.interaction_days from anon, authenticated;
alter table private.interaction_days enable row level security;

create or replace function private.trg_touch_day()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.interaction_days (couple_id, day)
  select new.couple_id, (new.created_at at time zone c.anchor_timezone)::date
  from public.couples c where c.id = new.couple_id
  on conflict do nothing;
  return new;
end $$;

create or replace function private.trg_touch_day_reaction()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.interaction_days (couple_id, day)
  select new.couple_id, (new.updated_at at time zone c.anchor_timezone)::date
  from public.couples c where c.id = new.couple_id
  on conflict do nothing;
  return new;
end $$;

create trigger taps_touch_day             after insert on public.taps             for each row execute function private.trg_touch_day();
create trigger heartbeats_touch_day       after insert on public.heartbeats       for each row execute function private.trg_touch_day();
create trigger vibe_checkins_touch_day    after insert on public.vibe_checkins    for each row execute function private.trg_touch_day();
create trigger prompt_responses_touch_day after insert on public.prompt_responses for each row execute function private.trg_touch_day();
create trigger hand_holds_touch_day       after insert on public.hand_holds       for each row execute function private.trg_touch_day();
create trigger letters_touch_day          after insert on public.letters          for each row execute function private.trg_touch_day();
create trigger tuck_ins_touch_day         after insert on public.tuck_ins         for each row execute function private.trg_touch_day();
create trigger prompt_reactions_touch_day after insert or update on public.prompt_reactions
  for each row execute function private.trg_touch_day_reaction();

-- backfill from existing rows
insert into private.interaction_days (couple_id, day)
select distinct c.id, (t.ts at time zone c.anchor_timezone)::date
from public.couples c
join (
  select couple_id, created_at ts from public.taps
  union all select couple_id, created_at from public.heartbeats
  union all select couple_id, created_at from public.vibe_checkins
  union all select couple_id, created_at from public.prompt_responses
  union all select couple_id, created_at from public.hand_holds
  union all select couple_id, created_at from public.letters
  union all select couple_id, created_at from public.tuck_ins
) t on t.couple_id = c.id
on conflict do nothing;

-- ---------------------------------------------------------------- do_tap: hugs do not count toward taps
create or replace function private.do_tap(p_user uuid, p_client_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_couple uuid := private.active_couple_of(p_user);
  v_to uuid; v_tz text; v_count int; v_rows int; v_name text;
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
  if v_count = 1 and not private.is_asleep(v_to) then
    insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key)
    values (v_to, 'tap', v_name, v_name || ' is thinking of you 💗',
            jsonb_build_object('couple_id', v_couple, 'sender_id', p_user, 'today_count', v_count), false, 'tap');
  else
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    values (v_to, 'tap', jsonb_build_object('couple_id', v_couple, 'sender_id', p_user, 'today_count', v_count),
            true, 'tap');
  end if;
  return v_count;
end $$;

-- ---------------------------------------------------------------- public RPCs
-- one-tap hug ("need a hug" vibe reply). Idempotent on the client id. 50/day.
create or replace function public.send_hug(p_client_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_tz text; v_name text; v_count int; v_rows int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  v_to := case when v_couple is null then null else private.partner_of(v_couple, uid) end;
  if v_to is null then perform private.err('NOT_PAIRED'); end if;
  select timezone, coalesce(display_name, 'Your partner') into v_tz, v_name from public.profiles where id = uid;
  perform pg_advisory_xact_lock(hashtextextended('hug:' || uid::text, 0));
  if exists (select 1 from public.taps where id = p_client_id) then return; end if; -- idempotent replay
  select count(*) into v_count from public.taps
   where sender_id = uid and kind = 'hug'
     and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if v_count >= 50 then perform private.err('RATE_LIMITED'); end if;
  insert into public.taps (id, couple_id, sender_id, kind) values (p_client_id, v_couple, uid, 'hug')
    on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return; end if;
  perform private.broadcast(v_couple, 'hug', jsonb_build_object('sender_id', uid, 'client_id', p_client_id));
  -- awake -> alert now; asleep -> silent row + one digest at sleep_end (same as heartbeats)
  perform private.notify_user(v_to, 'hug', v_name, v_name || ' sent you a hug 🤗',
    jsonb_build_object('couple_id', v_couple, 'sender_id', uid, 'client_id', p_client_id), 'hug');
end $$;

-- recipient's client displayed a received tap/hug ('tap') or heartbeat -> "felt" echo to the sender.
-- Returns true only when felt_at was newly recorded; false = already felt or receipts disabled.
create or replace function public.ack_felt(p_kind text, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_sender uuid; v_share boolean; v_rows int; v_at timestamptz := now();
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_kind is null or p_kind not in ('tap','heartbeat') then perform private.err('INVALID_KIND'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  if p_kind = 'tap' then
    select sender_id into v_sender from public.taps where id = p_id and couple_id = v_couple;
  else
    select sender_id into v_sender from public.heartbeats where id = p_id and couple_id = v_couple;
  end if;
  if v_sender is null or v_sender = uid then perform private.err('NOT_RECIPIENT'); end if;
  select share_felt_receipts into v_share from public.profiles where id = uid;
  if not coalesce(v_share, true) then return false; end if;
  if p_kind = 'tap' then
    update public.taps set felt_at = v_at where id = p_id and felt_at is null;
  else
    update public.heartbeats set felt_at = v_at where id = p_id and felt_at is null;
  end if;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return false; end if;
  perform private.broadcast(v_couple, 'felt', jsonb_build_object(
    'kind', p_kind, 'id', p_id, 'sender_id', v_sender, 'recipient_id', uid, 'felt_at', v_at));
  return true;
end $$;

create or replace function public.react_to_answer(p_answer_id uuid, p_reaction text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; r public.prompt_responses;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_reaction is null or p_reaction not in ('heart','laugh','hug','wow','fire') then
    perform private.err('INVALID_REACTION');
  end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  select * into r from public.prompt_responses where id = p_answer_id and couple_id = v_couple;
  if not found then perform private.err('ANSWER_NOT_FOUND'); end if;
  if r.user_id = uid then perform private.err('CANNOT_REACT_OWN'); end if;
  -- reveal condition (ADR-006): the caller has answered this prompt too (the partner's answer exists)
  if not private.has_answered(r.couple_prompt_id) then perform private.err('NOT_REVEALED'); end if;
  insert into public.prompt_reactions (couple_id, couple_prompt_id, response_id, reactor_id, reaction)
  values (v_couple, r.couple_prompt_id, r.id, uid, p_reaction)
  on conflict (response_id, reactor_id) do update set reaction = excluded.reaction, updated_at = now();
  perform private.broadcast(v_couple, 'answer_reaction', jsonb_build_object(
    'couple_prompt_id', r.couple_prompt_id, 'answer_id', r.id, 'reactor_id', uid, 'reaction', p_reaction));
end $$;

create or replace function public.clear_answer_reaction(p_answer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  d public.prompt_reactions;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  delete from public.prompt_reactions
   where response_id = p_answer_id and reactor_id = uid
     and couple_id in (select private.get_my_readable_couple_ids())
  returning * into d;
  if found then
    perform private.broadcast(d.couple_id, 'answer_reaction', jsonb_build_object(
      'couple_prompt_id', d.couple_prompt_id, 'answer_id', d.response_id, 'reactor_id', uid, 'reaction', null));
  end if;
end $$;

-- cumulative count of distinct calendar days (anchor timezone) with any interaction. Never resets.
create or replace function public.get_together_days()
returns int language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  return (select count(*)::int from private.interaction_days where couple_id = v_couple);
end $$;

-- ---------------------------------------------------------------- function grants
revoke all on function
  private.trg_touch_day(), private.trg_touch_day_reaction(), private.do_tap(uuid, uuid)
  from public, anon, authenticated;

revoke all on function
  public.send_hug(uuid), public.ack_felt(text, uuid), public.react_to_answer(uuid, text),
  public.clear_answer_reaction(uuid), public.get_together_days()
  from public, anon;
grant execute on function
  public.send_hug(uuid), public.ack_felt(text, uuid), public.react_to_answer(uuid, text),
  public.clear_answer_reaction(uuid), public.get_together_days()
  to authenticated;
