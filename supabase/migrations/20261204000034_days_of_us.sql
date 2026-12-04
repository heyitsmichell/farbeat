-- 0034: R15-16. "N days of us" meant two things: the Today pill counted distinct days with any interaction
-- (get_together_days), Welcome back counted calendar days since the invite was created (couples.created_at).
-- Decision (user, 2026-12-04): both count calendar days from the couple's "together since" date (Our dates),
-- falling back to the pairing day (the day the second member joined). Day 1 is the start day, in the couple's
-- anchor timezone. private.interaction_days stays as a ledger; nothing reads it for this count any more.

create or replace function private.together_start_day(p_couple uuid)
returns date language sql stable security definer set search_path = '' as $$
  select coalesce(
    c.together_since,
    (select (m.joined_at at time zone c.anchor_timezone)::date
       from public.couple_members m where m.couple_id = c.id
      order by m.joined_at offset 1 limit 1),
    (c.created_at at time zone c.anchor_timezone)::date)
  from public.couples c where c.id = p_couple
$$;

create or replace function private.together_day_count(p_couple uuid)
returns int language sql stable security definer set search_path = '' as $$
  select greatest(1, ((now() at time zone c.anchor_timezone)::date - private.together_start_day(c.id)) + 1)
  from public.couples c where c.id = p_couple
$$;

revoke all on function private.together_start_day(uuid), private.together_day_count(uuid) from public, anon, authenticated;

create or replace function public.get_together_days()
returns int language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  return private.together_day_count(v_couple);
end $$;

-- Body identical to 0013 except 'days'.
create or replace function public.get_welcome_back()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; c public.couples; v_partner uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then return null; end if;
  select * into c from public.couples where id = v_couple;
  select user_id into v_partner from public.couple_members where couple_id = v_couple and user_id <> uid and left_at is null limit 1;
  return jsonb_build_object(
    'my_name',       (select display_name from public.profiles where id = uid),
    'partner_name',  (select display_name from public.profiles where id = v_partner),
    'days',          private.together_day_count(v_couple),
    'pro',           private.is_couple_premium(v_couple),
    'letters',       (select count(*) from public.letters where couple_id = v_couple),
    'doodles',       (select count(*) from public.doodles where couple_id = v_couple),
    'voices',        (select count(*) from public.morning_voices where couple_id = v_couple),
    'prefs_restored', exists (select 1 from public.user_prefs where user_id = uid and prefs <> '{}'::jsonb)
  );
end $$;

revoke all on function public.get_together_days(), public.get_welcome_back() from public, anon;
grant execute on function public.get_together_days(), public.get_welcome_back() to authenticated;
