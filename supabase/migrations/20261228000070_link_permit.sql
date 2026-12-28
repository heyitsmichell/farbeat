-- QA-P2-352: 0069 accepted a fresh code or password from any of the person's phones. Now the phone that connects has to
-- show its own proof first and gets a permit: one minute, one use, for exactly the account that was picked.
create table private.link_permits (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  provider    text not null,
  provider_id text not null,
  created_at  timestamptz not null default now()
);
alter table private.link_permits enable row level security;
revoke all on private.link_permits from public, anon, authenticated;

create or replace function public.allow_link(p_provider text, p_provider_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_session uuid := nullif((select auth.jwt()) ->> 'session_id', '')::uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_provider is null or p_provider not in ('google', 'apple') or coalesce(length(p_provider_id), 0) not between 1 and 255 then
    perform private.err('INVALID_ARGS');
  end if;
  -- the proof of this very sign-in (the app asks for 5 minutes, picking an account takes time)
  if not exists (
    select 1 from auth.sessions s join auth.mfa_amr_claims a on a.session_id = s.id
    where s.id = v_session and s.user_id = uid and a.authentication_method in ('otp', 'password')
      and a.created_at > now() - interval '10 minutes') then perform private.err('CONFIRM_FIRST'); end if;
  insert into private.link_permits (user_id, provider, provider_id) values (uid, p_provider, p_provider_id)
  on conflict (user_id) do update set provider = excluded.provider, provider_id = excluded.provider_id, created_at = now();
end $$;
revoke all on function public.allow_link(text, text) from public, anon;
grant execute on function public.allow_link(text, text) to authenticated;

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
  -- The permit from allow_link, used up here.
  delete from private.link_permits p where p.user_id = new.user_id and p.provider = new.provider
    and p.provider_id = new.provider_id and p.created_at > now() - interval '1 minute';
  if found then return new; end if;
  raise exception 'CONFIRM_FIRST' using errcode = 'P0001';
end $$;
revoke all on function private.guard_new_identity() from public, anon, authenticated;
