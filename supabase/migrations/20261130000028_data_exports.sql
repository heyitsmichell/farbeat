-- 0028: "Download my data". A request row per export; the export-data function writes the JSON file to the private 'exports' bucket.
create table public.data_exports (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending','ready','failed','cancelled')),
  requested_at timestamptz not null default now(),
  ready_at     timestamptz,
  path         text check (path is null or char_length(path) <= 300),
  expires_at   timestamptz
);
create index data_exports_user_idx on public.data_exports (user_id, requested_at desc);
alter table public.data_exports enable row level security;
revoke all on public.data_exports from anon, authenticated;
grant select on public.data_exports to authenticated;
create policy data_exports_select on public.data_exports for select to authenticated
  using (user_id = (select auth.uid()));

create function public.request_data_export() returns public.data_exports
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_row public.data_exports;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('data_export:' || v_uid::text, 0));
  if exists (select 1 from public.data_exports where user_id = v_uid and status = 'pending')
     or exists (select 1 from public.data_exports where user_id = v_uid and status = 'ready' and requested_at > now() - interval '24 hours') then
    raise exception 'EXPORT_RATE_LIMITED' using errcode = 'P0001';
  end if;
  insert into public.data_exports (user_id) values (v_uid) returning * into v_row;
  return v_row;
end $$;

create function public.cancel_data_export(p_id uuid) returns public.data_exports
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_row public.data_exports;
begin
  if v_uid is null then raise exception 'NOT_AUTHENTICATED' using errcode = '28000'; end if;
  update public.data_exports set status = 'cancelled'
   where id = p_id and user_id = v_uid and status = 'pending' returning * into v_row;
  if not found then raise exception 'EXPORT_NOT_FOUND' using errcode = 'P0001'; end if;
  return v_row;
end $$;
revoke all on function public.request_data_export() from public, anon;
revoke all on function public.cancel_data_export(uuid) from public, anon;
grant execute on function public.request_data_export() to authenticated;
grant execute on function public.cancel_data_export(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit) values ('exports', 'exports', false, 52428800)
  on conflict (id) do nothing;
-- Read-only, own folder only. Writes happen with the service role inside the export-data function.
create policy exports_read_own on storage.objects for select to authenticated
  using (bucket_id = 'exports' and (storage.foldername(name))[1] = (select auth.uid())::text);
