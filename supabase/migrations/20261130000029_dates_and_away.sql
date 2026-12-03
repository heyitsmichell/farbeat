-- "Our dates" (together since, birthdays) and the "While you were away" summary.
-- Partners already read each other's profile row (profiles_select), so birth_month/birth_day need no new policy.
-- Writes go only through the RPCs below; the owner-update column grant is not widened.

alter table public.couples add column together_since date;

alter table public.profiles
  add column birth_month smallint,
  add column birth_day   smallint,
  add constraint profiles_birthday_valid check (
    (birth_month is null and birth_day is null)
    or (birth_month between 1 and 12 and birth_day between 1 and 31
        and birth_day <= (array[31,29,31,30,31,30,31,31,30,31,30,31])[birth_month])
  );

create or replace function public.set_together_since(p_date date)
returns date language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  if p_date is not null and (p_date > current_date + 1 or p_date < date '1950-01-01') then
    perform private.err('INVALID_DATE');
  end if;
  update public.couples set together_since = p_date where id = v_couple;
  return p_date;
end $$;

create or replace function public.set_my_birthday(p_month int, p_day int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if private.active_couple_of(uid) is null then perform private.err('NOT_PAIRED'); end if;
  if p_month is null and p_day is null then
    update public.profiles set birth_month = null, birth_day = null where id = uid;
    return true;
  end if;
  if p_month is null or p_day is null or p_month not between 1 and 12 or p_day < 1
     or p_day > (array[31,29,31,30,31,30,31,31,30,31,30,31])[p_month] then
    perform private.err('INVALID_DATE');
  end if;
  update public.profiles set birth_month = p_month, birth_day = p_day where id = uid;
  return true;
end $$;

create or replace function public.get_away_summary(p_since timestamptz)
returns table (hearts int, hugs int, heartbeats int, touches int, doodles int, voices int, letters int, answered_prompt boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_partner uuid; v_since timestamptz;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then perform private.err('NOT_PAIRED'); end if;
  v_partner := private.partner_of(v_couple, uid);
  v_since := greatest(coalesce(p_since, now() - interval '7 days'), now() - interval '7 days');
  return query select
    (select count(*) from public.taps t where t.couple_id = v_couple and t.sender_id = v_partner and t.kind <> 'hug' and t.created_at >= v_since)::int,
    (select count(*) from public.taps t where t.couple_id = v_couple and t.sender_id = v_partner and t.kind = 'hug' and t.created_at >= v_since)::int,
    (select count(*) from public.heartbeats h where h.couple_id = v_couple and h.sender_id = v_partner and h.created_at >= v_since)::int,
    (select count(*) from public.touches x where x.couple_id = v_couple and x.sender_id = v_partner and x.created_at >= v_since)::int,
    (select count(*) from public.doodles d where d.couple_id = v_couple and d.sender_id = v_partner and d.recipient_id = uid and d.created_at >= v_since)::int,
    (select count(*) from public.morning_voices m where m.couple_id = v_couple and m.sender_id = v_partner and m.recipient_id = uid
       and m.released_at is not null and m.superseded_at is null and m.released_at >= v_since)::int,
    (select count(*) from public.letters l where l.couple_id = v_couple and l.author_id = v_partner and l.recipient_id = uid and l.created_at >= v_since)::int,
    exists (select 1 from public.prompt_responses r where r.couple_id = v_couple and r.user_id = v_partner and r.created_at >= v_since);
end $$;

revoke all on function public.set_together_since(date) from public, anon;
revoke all on function public.set_my_birthday(int, int) from public, anon;
revoke all on function public.get_away_summary(timestamptz) from public, anon;
grant execute on function public.set_together_since(date) to authenticated;
grant execute on function public.set_my_birthday(int, int) to authenticated;
grant execute on function public.get_away_summary(timestamptz) to authenticated;
