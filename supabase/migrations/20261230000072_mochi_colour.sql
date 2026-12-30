-- Choose your own Mochi colour (docs/CONTRACT-mochi-colours-2026-12-30.md, section 2).
-- Each person may pick one of six colours. null = not chosen: the app keeps the old rule (you yellow, them pink).
-- The partner reads it through the existing profiles_select policy. Clients change it only through set_mochi_colour().
-- Free for everyone. A later wardrobe (Pro) would get its own column and RPC.

alter table public.profiles add column if not exists mochi_colour text
  check (mochi_colour is null or mochi_colour in ('butter', 'blush', 'sky', 'mint', 'peach', 'cloud'));

-- Changes in the last 24 hours, for the limit. Private, so the partner can't see how often someone changes colour.
create table if not exists private.mochi_colour_changes (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists mochi_colour_changes_user_idx on private.mochi_colour_changes (user_id, created_at desc);
alter table private.mochi_colour_changes enable row level security; -- deny-all, like the other private tables (QA-A12)

-- p_colour null clears the choice. Tells the partner's open app to refetch at once (profile_changed); no push.
create or replace function public.set_mochi_colour(p_colour text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_old text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_colour is not null and p_colour not in ('butter', 'blush', 'sky', 'mint', 'peach', 'cloud') then
    perform private.err('INVALID_COLOR'); -- copy already in errors.ts
  end if;
  select mochi_colour into v_old from public.profiles where id = uid;
  if not found then return; end if; -- no profile row yet: nothing to change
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
