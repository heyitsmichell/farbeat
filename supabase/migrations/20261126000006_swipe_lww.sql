-- ADR-007: offline-replayed swipes are last-write-wins by client swiped_at.
-- An older replay must never overwrite a newer swipe.
create or replace function private.swipes_lww()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.swiped_at < old.swiped_at then
    return old; -- keep the newer row unchanged
  end if;
  return new;
end $$;

drop trigger if exists date_swipes_lww on public.date_swipes;
create trigger date_swipes_lww before update on public.date_swipes
  for each row execute function private.swipes_lww();
revoke all on function private.swipes_lww() from public, anon, authenticated;
