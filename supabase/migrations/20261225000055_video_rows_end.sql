-- QA-P2-181: a taken-back, deleted or ended video lost its file at night, but its row (note, answer, length) stayed for good.
-- The nightly clean-up already calls svc_dead_videos(), so it now also removes those rows, a day after they ended.
-- A file whose row is gone is still listed until it is really deleted. Rows and files of an open report stay.
create or replace function public.svc_dead_videos(p_limit int default 500)
returns setof text language plpgsql security definer set search_path = '' as $$
begin
  delete from public.videos v
  where v.created_at < now() - interval '1 day' -- the 50 a day cap counts taken-back ones too
    and (v.gone_at < now() - interval '1 day' or private.video_ends_at(v) < now() - interval '1 day')
    and not private.is_reported_object('videos', v.storage_path);
  return query select o.name from storage.objects o
    where o.bucket_id = 'videos' and o.created_at < now() - interval '1 day'
      and not exists (select 1 from public.videos v where v.storage_path = o.name and private.video_live(v))
      and not private.is_reported_object('videos', o.name)
    order by o.created_at limit least(greatest(p_limit, 1), 1000);
end $$;
revoke all on function public.svc_dead_videos(int) from public, anon, authenticated;
grant execute on function public.svc_dead_videos(int) to service_role;
