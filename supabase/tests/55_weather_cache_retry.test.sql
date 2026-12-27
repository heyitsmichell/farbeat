-- Booking a weather request (migration 20261227000063_weather_cache_retry.sql).
begin;
create extension if not exists pgtap with schema extensions;

select plan(5);

-- rights
select ok(not has_function_privilege(r.role, 'public.svc_reserve_weather_fetch(numeric,numeric,timestamptz)', 'execute'),
          r.role || ' cannot execute svc_reserve_weather_fetch')
from unnest(array['anon', 'authenticated']) r(role);
select ok(has_function_privilege('service_role', 'public.svc_reserve_weather_fetch(numeric,numeric,timestamptz)', 'execute'),
          'service_role can execute svc_reserve_weather_fetch');

delete from private.weather_cache;
set local role service_role;
select public.svc_reserve_weather_fetch(1.3, 103.8, now() + interval '3 hours');
select is((select steps::text || '/' || (last_modified is null)::text || '/' || (next_fetch_at = now() + interval '3 hours')::text
             from public.svc_weather_cache('[{"lat":1.3,"lon":103.8}]')), '[]/true/true', 'a new cell is booked with empty steps');

select public.svc_put_weather_cache(1.3, 103.8, '[{"c":30}]', 'lm1', now() + interval '3 hours');
select public.svc_reserve_weather_fetch(1.3, 103.8, now() + interval '50 minutes');
select is((select (steps->0->>'c') || '/' || last_modified || '/' || (next_fetch_at = now() + interval '50 minutes')::text
             from public.svc_weather_cache('[{"lat":1.3,"lon":103.8}]')), '30/lm1/true',
          'an existing cell keeps its forecast and gets the new time');
reset role;

select * from finish();
rollback;
