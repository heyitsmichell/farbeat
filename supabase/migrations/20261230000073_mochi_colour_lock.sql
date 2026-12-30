-- Review fixes for set_mochi_colour (0072 is live, so it is replaced here, QA-P2-373):
-- 1. Lock my own profile row first, so calls sent at the same moment queue up and can't pass the 20-a-day limit together.
-- 2. With no profile row, say NO_PROFILE instead of returning as if it had saved.
-- Everything else is as in 0072.
create or replace function public.set_mochi_colour(p_colour text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_old text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_colour is not null and p_colour not in ('butter', 'blush', 'sky', 'mint', 'peach', 'cloud') then
    perform private.err('INVALID_COLOR');
  end if;
  select mochi_colour into v_old from public.profiles where id = uid for update;
  if not found then perform private.err('NO_PROFILE'); end if;
  if v_old is not distinct from p_colour then return; end if; -- nothing changes, nothing counts
  if (select count(*) from private.mochi_colour_changes
       where user_id = uid and created_at > now() - interval '24 hours') >= 20 then
    perform private.err('RATE_LIMITED');
  end if;
  insert into private.mochi_colour_changes (user_id) values (uid);
  delete from private.mochi_colour_changes where user_id = uid and created_at < now() - interval '2 days';
  update public.profiles set mochi_colour = p_colour where id = uid;
  v_couple := private.active_couple_of(uid);
  if v_couple is not null then
    perform private.broadcast(v_couple, 'profile_changed', jsonb_build_object('user_id', uid));
  end if;
end $$;
revoke all on function public.set_mochi_colour(text) from public, anon;
grant execute on function public.set_mochi_colour(text) to authenticated;
