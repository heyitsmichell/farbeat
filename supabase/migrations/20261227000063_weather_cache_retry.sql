-- QA-P2-309: the weather function books a cell's next request time before and after it asks MET Norway.

-- Booked before the request (3 h), so a forecast that cannot be saved is not asked for again at once;
-- moved closer when the request fails, so a failing cell queues behind the ones that waited longer.
-- A new cell has no forecast yet (empty steps); an existing one keeps its forecast.
create function public.svc_reserve_weather_fetch(p_lat numeric, p_lon numeric, p_next_fetch_at timestamptz)
returns void language sql security definer set search_path = '' as $$
  insert into private.weather_cache (lat, lon, steps, last_modified, next_fetch_at)
  values (p_lat, p_lon, '[]'::jsonb, null, p_next_fetch_at)
  on conflict (lat, lon) do update
     set next_fetch_at = excluded.next_fetch_at, updated_at = now()
$$;

revoke all on function public.svc_reserve_weather_fetch(numeric, numeric, timestamptz) from public, anon, authenticated;
grant execute on function public.svc_reserve_weather_fetch(numeric, numeric, timestamptz) to service_role;

-- An unused cell stays until its forecast expires: turning weather off and on must not ask MET Norway
-- again early. `create or replace` keeps the rights given in migration 62.
create or replace function public.svc_clean_weather_cache()
returns void language sql security definer set search_path = '' as $$
  delete from private.weather_cache c
   where c.next_fetch_at <= now()
     and not exists (select 1 from public.svc_weather_targets() t where t.lat = c.lat and t.lon = c.lon)
$$;
