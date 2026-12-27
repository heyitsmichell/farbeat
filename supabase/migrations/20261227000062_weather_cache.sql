-- Weather comes from MET Norway instead of Open-Meteo (docs/CONTRACT-weather-met-2026-12-27.md).
-- Their terms ask us to keep each forecast and not to ask again before it expires, so it is cached per
-- rounded position. No user id in it.

create table private.weather_cache (
  lat           numeric(4,1) not null,
  lon           numeric(4,1) not null,
  steps         jsonb not null,          -- [{"t": ISO time, "c": temperature, "s": symbol code or null}]
  last_modified text,
  next_fetch_at timestamptz not null,
  updated_at    timestamptz not null default now(),
  primary key (lat, lon)
);
alter table private.weather_cache enable row level security;
revoke all on private.weather_cache from public, anon, authenticated;

create function public.svc_weather_cache(p_cells jsonb)
returns table (lat numeric, lon numeric, steps jsonb, last_modified text, next_fetch_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.lat, c.lon, c.steps, c.last_modified, c.next_fetch_at
  from private.weather_cache c
  where (c.lat, c.lon) in (select x.lat, x.lon from jsonb_to_recordset(p_cells) as x(lat numeric, lon numeric))
$$;

-- p_steps null = the forecast did not change (304): keep the old one and move next_fetch_at.
create function public.svc_put_weather_cache(p_lat numeric, p_lon numeric, p_steps jsonb, p_last_modified text,
                                             p_next_fetch_at timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_steps is null or p_steps = 'null'::jsonb then
    update private.weather_cache c set next_fetch_at = p_next_fetch_at, updated_at = now()
     where c.lat = p_lat::numeric(4,1) and c.lon = p_lon::numeric(4,1);
    return;
  end if;
  insert into private.weather_cache (lat, lon, steps, last_modified, next_fetch_at)
  values (p_lat, p_lon, p_steps, p_last_modified, p_next_fetch_at)
  on conflict (lat, lon) do update
     set steps = excluded.steps, last_modified = excluded.last_modified,
         next_fetch_at = excluded.next_fetch_at, updated_at = now();
end $$;

-- A city nobody uses does not stay.
create function public.svc_clean_weather_cache()
returns void language sql security definer set search_path = '' as $$
  delete from private.weather_cache c
   where not exists (select 1 from public.svc_weather_targets() t where t.lat = c.lat and t.lon = c.lon)
$$;

revoke all on function
  public.svc_weather_cache(jsonb), public.svc_put_weather_cache(numeric, numeric, jsonb, text, timestamptz),
  public.svc_clean_weather_cache()
  from public, anon, authenticated;
grant execute on function
  public.svc_weather_cache(jsonb), public.svc_put_weather_cache(numeric, numeric, jsonb, text, timestamptz),
  public.svc_clean_weather_cache()
  to service_role;

-- ---------------------------------------------------------------- timer (same name = replaced)
-- Never on the hour, as MET Norway asks.
do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping schedules';
    return;
  end if;
  begin
    execute 'select cron.schedule($1,$2,$3)' using 'weather-refresh','11,41 * * * *','select private.call_edge_function(''weather-refresh'')';
  exception when others then
    raise exception 'weather-refresh cron registration failed: %', sqlerrm;
  end;
end $$;
