-- Someone who came with Google can add a password. The sign-in server then accepts email and password, but keeps no
-- "email" entry for that person: the app would not show it, and Google could never be disconnected (it counts as the last way in).
-- true = there is an email way (already, or added now), false = no password is set yet. Gives no new access: the password
-- already signs in with the account's own confirmed address.
create or replace function public.add_email_way() returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); u record;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if exists (select 1 from auth.identities i where i.user_id = uid and i.provider = 'email') then return true; end if;
  select x.email, x.email_confirmed_at, x.encrypted_password into u from auth.users x where x.id = uid;
  if u.email_confirmed_at is null or coalesce(u.email, '') = '' or coalesce(u.encrypted_password, '') = '' then return false; end if;
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (uid::text, uid, jsonb_build_object('sub', uid, 'email', u.email, 'email_verified', true, 'phone_verified', false), 'email', now(), now(), now())
  on conflict (provider_id, provider) do nothing;
  return true;
end $$;
revoke all on function public.add_email_way() from public, anon;
grant execute on function public.add_email_way() to authenticated;
