-- Something for your Mochi to wear (docs/CONTRACT-mochi-accessories-2027-01-01.md, section 3).
-- One item or nothing. null = nothing. The scarf is free; the bow, flower and luggage tag are part of Farbeat Pro.
-- The partner reads it through the existing profiles_select policy. Clients change it only through set_mochi_wear().
-- When Pro ends, what is on stays on: only putting on another Pro item asks for Pro.

alter table public.profiles add column if not exists mochi_wear text
  check (mochi_wear is null or mochi_wear in ('scarf', 'bow', 'flower', 'luggage_tag'));

-- Changes in the last 24 hours, for the limit. Its own count, so changing colours doesn't use it up.
create table if not exists private.mochi_wear_changes (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists mochi_wear_changes_user_idx on private.mochi_wear_changes (user_id, created_at desc);
alter table private.mochi_wear_changes enable row level security; -- deny-all, like the other private tables (QA-A12)

-- p_wear null takes it off. Tells the partner's open app to refetch at once (profile_changed); no push.
create or replace function public.set_mochi_wear(p_wear text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_old text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_wear is not null and p_wear not in ('scarf', 'bow', 'flower', 'luggage_tag') then
    perform private.err('INVALID_ITEM');
  end if;
  -- lock my row first, so calls sent at the same moment queue up and can't pass the limit together (as in 0073)
  select mochi_wear into v_old from public.profiles where id = uid for update;
  if not found then perform private.err('NO_PROFILE'); end if;
  if v_old is not distinct from p_wear then return; end if; -- nothing changes, nothing counts
  v_couple := private.active_couple_of(uid);
  if p_wear is not null and p_wear <> 'scarf' then
    perform private.require_pro(v_couple, 'mochi_wear'); -- no partner yet counts as no Pro: Pro belongs to a couple
  end if;
  if (select count(*) from private.mochi_wear_changes
       where user_id = uid and created_at > now() - interval '24 hours') >= 20 then
    perform private.err('RATE_LIMITED');
  end if;
  insert into private.mochi_wear_changes (user_id) values (uid);
  delete from private.mochi_wear_changes where user_id = uid and created_at < now() - interval '2 days';
  update public.profiles set mochi_wear = p_wear where id = uid;
  if v_couple is not null then
    perform private.broadcast(v_couple, 'profile_changed', jsonb_build_object('user_id', uid));
  end if;
end $$;
revoke all on function public.set_mochi_wear(text) from public, anon;
grant execute on function public.set_mochi_wear(text) to authenticated;
