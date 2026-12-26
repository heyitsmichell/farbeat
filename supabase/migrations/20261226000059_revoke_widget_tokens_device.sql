-- Signing out on one phone revoked the widget tokens on all of them: the other phones' hearts then failed with 401.
-- With p_device_id only that phone's token goes. Null = all, so installed apps, which send no argument, keep working.
drop function public.revoke_widget_tokens();

create function public.revoke_widget_tokens(p_device_id text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  update private.widget_tokens set revoked_at = now()
   where user_id = uid and revoked_at is null and (p_device_id is null or device_id = p_device_id);
end $$;

revoke all on function public.revoke_widget_tokens(text) from public, anon;
grant execute on function public.revoke_widget_tokens(text) to authenticated;

-- This trigger revoked every widget token when the last push token went: on sign-out, and also when a push address expired.
-- Unpairing revokes them by itself (couple_members_revoke_widget); deleting the account removes the rows (cascade).
drop trigger push_tokens_revoke_widget on public.push_tokens;
drop function private.trg_revoke_widget_on_push_clear();
