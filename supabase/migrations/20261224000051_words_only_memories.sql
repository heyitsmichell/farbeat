-- Words-only memories (kind 'milestone', saved by a date night without a photo) could not be edited or deleted:
-- both functions from 0023 only accepted photos. A words-only memory must keep some words.
create or replace function public.edit_memory(p_id uuid, p_caption text, p_taken_on date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_partner uuid; v_kind public.memory_kind;
  v_caption text := nullif(btrim(p_caption), '');
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  if v_caption is not null and char_length(v_caption) > 280 then perform private.err('INVALID_CAPTION'); end if;
  if p_taken_on is not null and (p_taken_on > current_date + 1 or p_taken_on < date '1970-01-01') then
    perform private.err('INVALID_DATE');
  end if;
  select kind into v_kind from public.memories
   where id = p_id and user_id = uid and couple_id = v_couple and kind in ('photo', 'milestone') for update;
  if not found then perform private.err('MEMORY_NOT_FOUND'); end if;
  if v_kind = 'milestone' and v_caption is null then perform private.err('CAPTION_REQUIRED'); end if;
  update public.memories set caption = v_caption, milestone_date = p_taken_on where id = p_id;
end $$;

-- returns the storage path so the client can remove the photo object; null when there was no photo
create or replace function public.delete_memory(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_partner uuid; v_path text;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  delete from public.memories where id = p_id and user_id = uid and couple_id = v_couple and kind in ('photo', 'milestone')
  returning storage_path into v_path;
  if not found then perform private.err('MEMORY_NOT_FOUND'); end if;
  return v_path;
end $$;
