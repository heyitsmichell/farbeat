-- Delete the visit fund. Either partner may delete the couple's open fund; its entries go by cascade.
-- Repeat-safe: an id that is not this couple's open fund changes nothing and tells the caller nothing.
create or replace function public.fund_delete(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  if p_id is null then perform private.err('INVALID_ARGS'); end if;
  delete from public.visit_funds where id = p_id and couple_id = v_couple and closed_at is null;
  if found then
    perform private.broadcast(v_couple, 'fund_updated', jsonb_build_object('fund_id', p_id));
  end if;
  return private.fund_view(v_couple, uid);
end $$;

revoke all on function public.fund_delete(uuid) from public, anon;
grant execute on function public.fund_delete(uuid) to authenticated;
