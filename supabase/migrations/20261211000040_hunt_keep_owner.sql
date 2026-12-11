-- 0040: Fix keep_hunt_photo for the partner who set the hunt (QA-P2-38).
-- The photo lives at <couple>/<photographer>/..., and memories_storage_path_chk
-- requires storage_path to start with <couple_id>/<user_id>/. 0039 inserted the
-- memory as the caller, so only the photographer could keep it; the setter
-- (the main case) always hit the check constraint. The memory now belongs to
-- the photographer (result.by), which game_move pins as the path owner.
create or replace function public.keep_hunt_photo(p_game_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; g public.games; v_memory uuid; v_result jsonb; v_by uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple into v_couple from private.require_pair(uid);
  select * into g from public.games where id=p_game_id and couple_id=v_couple for update;
  if not found then perform private.err('GAME_NOT_FOUND'); end if;
  if g.kind<>'hunt' or g.status<>'done' or not(g.result?'photo_path') or not(g.result?'by') then perform private.err('INVALID_MOVE'); end if;
  perform private.require_pro(v_couple,'game_hunt');
  if g.result?'kept_memory_id' then return (g.result->>'kept_memory_id')::uuid; end if;
  v_by:=(g.result->>'by')::uuid;
  insert into public.memories(couple_id,user_id,kind,storage_path,caption) values(v_couple,v_by,'photo',g.result->>'photo_path',g.result->>'prompt') returning id into v_memory;
  v_result:=jsonb_set(g.result,'{kept_memory_id}',to_jsonb(v_memory),true); update public.games set result=v_result where id=g.id;
  return v_memory;
end $$;

revoke all on function public.keep_hunt_photo(uuid) from public,anon;
grant execute on function public.keep_hunt_photo(uuid) to authenticated;
