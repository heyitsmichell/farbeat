-- Memories write path: add / edit / delete a photo memory through RPCs (client id for idempotent retries,
-- path prefix check, daily cap). Reads stay on the memories_select RLS policy. Photo memories are Pro to add;
-- editing and deleting your own memory never needs Pro. The storage object is removed by the client after
-- delete_memory returns the path (the author's storage delete policy allows it); the purge job covers the rest.

create or replace function public.add_memory(
  p_client_id uuid, p_photo_path text, p_caption text, p_taken_on date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_partner uuid; v_count int; v_rows int;
  v_caption text := nullif(btrim(p_caption), '');
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  perform pg_advisory_xact_lock(hashtextextended('memory:' || uid::text, 0));
  if p_client_id is null then perform private.err('INVALID_ID'); end if;
  if exists (select 1 from public.memories where id = p_client_id) then
    if not exists (select 1 from public.memories where id = p_client_id and user_id = uid) then
      perform private.err('ID_CONFLICT');
    end if;
    return p_client_id; -- replay
  end if;
  perform private.require_pro(v_couple, 'memories');
  if p_photo_path is null or char_length(p_photo_path) > 300
     or p_photo_path not like v_couple::text || '/' || uid::text || '/%'
     or position('..' in p_photo_path) > 0 then
    perform private.err('INVALID_PATH');
  end if;
  if v_caption is not null and char_length(v_caption) > 280 then perform private.err('INVALID_CAPTION'); end if;
  if p_taken_on is not null and (p_taken_on > current_date + 1 or p_taken_on < date '1970-01-01') then
    perform private.err('INVALID_DATE');
  end if;
  select count(*) into v_count from public.memories
   where user_id = uid and kind = 'photo' and created_at > now() - interval '1 day';
  if v_count >= 30 then perform private.err('RATE_LIMITED'); end if;
  insert into public.memories (id, couple_id, user_id, kind, storage_path, caption, milestone_date)
  values (p_client_id, v_couple, uid, 'photo', p_photo_path, v_caption, p_taken_on)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  return p_client_id;
end $$;

create or replace function public.edit_memory(p_id uuid, p_caption text, p_taken_on date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_partner uuid;
  v_caption text := nullif(btrim(p_caption), '');
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  if v_caption is not null and char_length(v_caption) > 280 then perform private.err('INVALID_CAPTION'); end if;
  if p_taken_on is not null and (p_taken_on > current_date + 1 or p_taken_on < date '1970-01-01') then
    perform private.err('INVALID_DATE');
  end if;
  update public.memories set caption = v_caption, milestone_date = p_taken_on
   where id = p_id and user_id = uid and couple_id = v_couple and kind = 'photo';
  if not found then perform private.err('MEMORY_NOT_FOUND'); end if;
end $$;

-- returns the storage path so the client can remove the photo object
create or replace function public.delete_memory(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_partner uuid; v_path text;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  delete from public.memories where id = p_id and user_id = uid and couple_id = v_couple and kind = 'photo'
  returning storage_path into v_path;
  if not found then perform private.err('MEMORY_NOT_FOUND'); end if;
  return v_path;
end $$;

revoke all on function public.add_memory(uuid, text, text, date), public.edit_memory(uuid, text, date), public.delete_memory(uuid)
  from public, anon;
grant execute on function public.add_memory(uuid, text, text, date), public.edit_memory(uuid, text, date), public.delete_memory(uuid)
  to authenticated;
