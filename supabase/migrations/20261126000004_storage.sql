insert into storage.buckets (id, name, public) values ('memories', 'memories', false)
  on conflict (id) do update set public = false;
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', false)
  on conflict (id) do update set public = false;

-- memories: {couple_id}/{user_id}/{uuid}.{ext}
create policy memories_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'memories'
         and (storage.foldername(name))[1] in (select c::text from private.get_my_readable_couple_ids() c));
create policy memories_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'memories'
         and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
         and (storage.foldername(name))[2] = (select auth.uid())::text
         and (select private.is_couple_premium(private.get_my_couple_id())));
create policy memories_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'memories' and (storage.foldername(name))[2] = (select auth.uid())::text);

-- avatars: {user_id}/{uuid}.{ext}; partner may read
create policy avatars_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars'
         and ((storage.foldername(name))[1] = (select auth.uid())::text
              or (storage.foldername(name))[1] = (select private.partner_id())::text));
create policy avatars_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_obj_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
