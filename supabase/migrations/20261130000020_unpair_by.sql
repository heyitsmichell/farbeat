-- Who ended the shared space, and a way for the person left behind to see it (partner-left screen).
alter table public.couples add column if not exists archived_by uuid references auth.users (id) on delete set null;

-- Same as 0003 plus archived_by. Still security definer with an empty search_path; account deletion keeps working
-- because svc_delete_user_content and the delete paths call this function unchanged.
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
  update public.couples set status = 'archived', archived_at = now(), archived_by = p_user, invite_code = null, invite_expires_at = null,
         is_premium = false, subscribed_by_user_id = null, subscription_expires_at = null
   where id = c.id;
  update public.couple_members set left_at = now() where couple_id = c.id and left_at is null;
end $$;

-- The caller's most recent archived couple inside the 30-day window, only while they have no active couple.
create or replace function public.get_my_ended_couple()
returns table (couple_id uuid, partner_name text, archived_at timestamptz, left_by_me boolean)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if private.active_couple_of(uid) is not null then return; end if;
  return query
    select c.id,
           (select p.display_name from public.couple_members o join public.profiles p on p.id = o.user_id
             where o.couple_id = c.id and o.user_id <> uid limit 1),
           c.archived_at,
           c.archived_by is not distinct from uid
      from public.couples c
      join public.couple_members m on m.couple_id = c.id and m.user_id = uid
     where c.status = 'archived' and c.archived_at > now() - interval '30 days'
     order by c.archived_at desc limit 1;
end $$;
revoke all on function public.get_my_ended_couple() from public, anon;
grant execute on function public.get_my_ended_couple() to authenticated;
