-- Helpers, grants, RLS policies.

-- ---------------------------------------------------------------- private helpers
create or replace function private.get_my_couple_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select cm.couple_id
  from public.couple_members cm
  join public.couples c on c.id = cm.couple_id
  where cm.user_id = (select auth.uid())
    and cm.left_at is null
    and c.status in ('pending', 'active')
  limit 1
$$;

create or replace function private.get_my_readable_couple_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select cm.couple_id
  from public.couple_members cm
  join public.couples c on c.id = cm.couple_id
  where cm.user_id = (select auth.uid())
    and ( (cm.left_at is null and c.status in ('pending', 'active'))
          or (c.status = 'archived' and c.archived_at > now() - interval '30 days') )
$$;

create or replace function private.is_couple_premium(p_couple_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select c.is_premium and (c.subscription_expires_at is null or c.subscription_expires_at > now())
     from public.couples c where c.id = p_couple_id), false)
$$;

create or replace function private.has_answered(p_couple_prompt_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.prompt_responses r
                 where r.couple_prompt_id = p_couple_prompt_id and r.user_id = (select auth.uid()))
$$;

create or replace function private.partner_has_answered(p_couple_prompt_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.prompt_responses r
                 where r.couple_prompt_id = p_couple_prompt_id and r.user_id <> (select auth.uid()))
$$;

create or replace function private.partner_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select cm.user_id
  from public.couple_members cm
  where cm.couple_id = (select private.get_my_couple_id())
    and cm.user_id <> (select auth.uid())
    and cm.left_at is null
  limit 1
$$;

-- prompt answers are accepted for today and yesterday (anchor tz) in my own couple
create or replace function private.prompt_open(p_couple_prompt_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.couple_prompts cp
    join public.couples c on c.id = cp.couple_id
    where cp.id = p_couple_prompt_id
      and cp.couple_id = (select private.get_my_couple_id())
      and cp.prompt_date >= (now() at time zone c.anchor_timezone)::date - 1)
$$;

revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function
  private.get_my_couple_id(), private.get_my_readable_couple_ids(), private.is_couple_premium(uuid),
  private.has_answered(uuid), private.partner_has_answered(uuid), private.partner_id(),
  private.prompt_open(uuid)
  to authenticated;

-- ---------------------------------------------------------------- grants
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;

grant select, insert on public.profiles to authenticated;
grant update (display_name, avatar_path, timezone, sleep_start, sleep_end, do_not_wake, weather_lat, weather_lon)
  on public.profiles to authenticated;
grant select, insert, update, delete on public.push_tokens to authenticated;
grant select on public.couples to authenticated;
grant update (next_visit_at, reunion_title, anchor_timezone, version) on public.couples to authenticated;
grant select on public.couple_members to authenticated;
grant select on public.user_entitlements to authenticated;
grant select, insert on public.vibe_checkins to authenticated;
grant select on public.latest_vibes to authenticated;
grant select on public.daily_prompts to authenticated;
grant select on public.couple_prompts to authenticated;
grant select, insert, update on public.prompt_responses to authenticated;
grant select on public.date_cards to authenticated;
grant select, insert, update, delete on public.date_swipes to authenticated;
grant select on public.date_matches to authenticated;
grant select, insert, update, delete on public.vault_items to authenticated;
grant select, insert, update, delete on public.memories to authenticated;
grant select on public.call_decks to authenticated;
grant select on public.call_cards to authenticated;
-- revenuecat_webhook_events, notification_outbox: no client access (service_role only)
grant all on all tables in schema public to service_role;

-- ---------------------------------------------------------------- RLS
alter table public.profiles                  enable row level security;
alter table public.push_tokens               enable row level security;
alter table public.couples                   enable row level security;
alter table public.couple_members            enable row level security;
alter table public.user_entitlements         enable row level security;
alter table public.vibe_checkins             enable row level security;
alter table public.daily_prompts             enable row level security;
alter table public.couple_prompts            enable row level security;
alter table public.prompt_responses          enable row level security;
alter table public.date_cards                enable row level security;
alter table public.date_swipes               enable row level security;
alter table public.date_matches              enable row level security;
alter table public.vault_items               enable row level security;
alter table public.memories                  enable row level security;
alter table public.call_decks                enable row level security;
alter table public.call_cards                enable row level security;
alter table public.revenuecat_webhook_events enable row level security;
alter table public.notification_outbox       enable row level security;

-- profiles: self + partner (read), self (write)
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or id = (select private.partner_id()));
create policy profiles_insert on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy push_tokens_all on public.push_tokens for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy couples_select on public.couples for select to authenticated
  using (id in (select private.get_my_readable_couple_ids()));
create policy couples_update on public.couples for update to authenticated
  using (id = (select private.get_my_couple_id()))
  with check (id = (select private.get_my_couple_id()));

create policy couple_members_select on public.couple_members for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));

create policy user_entitlements_select on public.user_entitlements for select to authenticated
  using (user_id = (select auth.uid()));

-- vibes: append-only, Pro not required (free habit)
create policy vibes_select on public.vibe_checkins for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy vibes_insert on public.vibe_checkins for insert to authenticated
  with check (couple_id = (select private.get_my_couple_id()) and user_id = (select auth.uid()));

create policy daily_prompts_select on public.daily_prompts for select to authenticated using (true);
create policy couple_prompts_select on public.couple_prompts for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));

-- prompt reveal (ADR-006)
create policy responses_select on public.prompt_responses for select to authenticated
  using (user_id = (select auth.uid())
         or (couple_id in (select private.get_my_readable_couple_ids())
             and (select private.has_answered(couple_prompt_id))));
create policy responses_insert on public.prompt_responses for insert to authenticated
  with check (user_id = (select auth.uid())
              and couple_id = (select private.get_my_couple_id())
              and (select private.prompt_open(couple_prompt_id)));
-- edits allowed until the partner has answered
create policy responses_update on public.prompt_responses for update to authenticated
  using (user_id = (select auth.uid())
         and couple_id = (select private.get_my_couple_id())
         and not (select private.partner_has_answered(couple_prompt_id)))
  with check (user_id = (select auth.uid())
              and couple_id = (select private.get_my_couple_id())
              and not (select private.partner_has_answered(couple_prompt_id)));

-- date vault
create policy date_cards_select on public.date_cards for select to authenticated using (true);
create policy swipes_select on public.date_swipes for select to authenticated
  using (user_id = (select auth.uid()) and couple_id in (select private.get_my_readable_couple_ids()));
create policy swipes_insert on public.date_swipes for insert to authenticated
  with check (user_id = (select auth.uid()) and couple_id = (select private.get_my_couple_id())
              and (select private.is_couple_premium(couple_id)));
create policy swipes_update on public.date_swipes for update to authenticated
  using (user_id = (select auth.uid()) and couple_id = (select private.get_my_couple_id()))
  with check (user_id = (select auth.uid()) and couple_id = (select private.get_my_couple_id()));
create policy swipes_delete on public.date_swipes for delete to authenticated
  using (user_id = (select auth.uid()) and couple_id = (select private.get_my_couple_id()));
create policy matches_select on public.date_matches for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));

-- vault: asymmetric (secret gifts hidden from their recipient)
create policy vault_select on public.vault_items for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids())
         and (secret_gift_for_user_id is null or secret_gift_for_user_id <> (select auth.uid())));
create policy vault_insert on public.vault_items for insert to authenticated
  with check (couple_id = (select private.get_my_couple_id())
              and created_by = (select auth.uid())
              and (secret_gift_for_user_id is null or secret_gift_for_user_id = (select private.partner_id()))
              and (select private.is_couple_premium(couple_id)));
create policy vault_update on public.vault_items for update to authenticated
  using (couple_id = (select private.get_my_couple_id())
         and (kind = 'bucket' or created_by = (select auth.uid()))
         and (secret_gift_for_user_id is null or secret_gift_for_user_id <> (select auth.uid())))
  with check (couple_id = (select private.get_my_couple_id())
              and (kind = 'bucket' or created_by = (select auth.uid()))
              and (secret_gift_for_user_id is null or secret_gift_for_user_id = (select private.partner_id())));
create policy vault_delete on public.vault_items for delete to authenticated
  using (couple_id = (select private.get_my_couple_id())
         and (kind = 'bucket' or created_by = (select auth.uid()))
         and (secret_gift_for_user_id is null or secret_gift_for_user_id <> (select auth.uid())));

-- memories
create policy memories_select on public.memories for select to authenticated
  using (couple_id in (select private.get_my_readable_couple_ids()));
create policy memories_insert on public.memories for insert to authenticated
  with check (couple_id = (select private.get_my_couple_id()) and user_id = (select auth.uid())
              and (select private.is_couple_premium(couple_id)));
create policy memories_update on public.memories for update to authenticated
  using (user_id = (select auth.uid()) and couple_id = (select private.get_my_couple_id()))
  with check (user_id = (select auth.uid()) and couple_id = (select private.get_my_couple_id()));
create policy memories_delete on public.memories for delete to authenticated
  using (user_id = (select auth.uid()) and couple_id = (select private.get_my_couple_id()));

-- call decks: titles are public to signed-in users (paywall preview); card text is Pro-only
create policy call_decks_select on public.call_decks for select to authenticated using (true);
create policy call_cards_select on public.call_cards for select to authenticated
  using ((select private.is_couple_premium((select private.get_my_couple_id()))));

-- ---------------------------------------------------------------- realtime
do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists "couple members receive broadcasts" on realtime.messages';
    execute $p$create policy "couple members receive broadcasts" on realtime.messages
      for select to authenticated
      using ( realtime.messages.extension = 'broadcast'
              and (select realtime.topic()) = 'couple:' || (select private.get_my_couple_id())::text )$p$;
  end if;
exception when insufficient_privilege or undefined_function then
  raise notice 'realtime.messages policy skipped: %', sqlerrm;
end $$;
