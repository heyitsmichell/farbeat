-- R2-C-11 on the server: a Google (or Apple) account can only be added to an account by someone who just proved
-- who they are. The app asks first (“Confirm it’s you”), but the sign-in server itself does not check it.
create or replace function private.guard_new_identity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.provider = 'email' then return new; end if;
  -- A new account: this is its first way to sign in.
  if not exists (select 1 from auth.identities i where i.user_id = new.user_id) then return new; end if;
  -- Signing in with the Google account of the account's own confirmed address.
  if (new.identity_data ->> 'email_verified') = 'true' and exists (
    select 1 from auth.users u where u.id = new.user_id and u.email_confirmed_at is not null
      and lower(u.email) = lower(new.identity_data ->> 'email')) then return new; end if;
  -- A code by email or a password in the last 10 minutes (the app asks for 5, picking an account takes time).
  if exists (
    select 1 from auth.mfa_amr_claims a join auth.sessions s on s.id = a.session_id
    where s.user_id = new.user_id and a.authentication_method in ('otp', 'password')
      and a.created_at > now() - interval '10 minutes') then return new; end if;
  raise exception 'CONFIRM_FIRST' using errcode = 'P0001';
end $$;
revoke all on function private.guard_new_identity() from public, anon, authenticated;

drop trigger if exists guard_new_identity on auth.identities;
create trigger guard_new_identity before insert on auth.identities
  for each row execute function private.guard_new_identity();
