-- The forecast cache for MET Norway (migration 20261227000062_weather_cache.sql).
begin;
create extension if not exists pgtap with schema extensions;

select plan(21);

-- rights
select ok(not has_function_privilege(r.role, f.fn, 'execute'), r.role || ' cannot execute ' || f.fn)
from unnest(array['anon', 'authenticated']) r(role),
     unnest(array['public.svc_weather_cache(jsonb)',
                  'public.svc_put_weather_cache(numeric,numeric,jsonb,text,timestamptz)',
                  'public.svc_clean_weather_cache()']) f(fn);
select ok(has_function_privilege('service_role', f.fn, 'execute'), 'service_role can execute ' || f.fn)
from unnest(array['public.svc_weather_cache(jsonb)',
                  'public.svc_put_weather_cache(numeric,numeric,jsonb,text,timestamptz)',
                  'public.svc_clean_weather_cache()']) f(fn);
select ok(not has_table_privilege(r.role, 'private.weather_cache', 'select,insert,update,delete'),
          r.role || ' has no rights on the cache')
from unnest(array['anon', 'authenticated']) r(role);
select ok((select relrowsecurity from pg_class where oid = 'private.weather_cache'::regclass), 'RLS is on');

-- upsert, as the function's role
delete from private.weather_cache;
set local role service_role;
select public.svc_put_weather_cache(1.3, 103.8, '[{"t":"2026-12-27T12:00:00Z","c":30,"s":"fog"}]', 'lm1', '2026-12-27T15:00:00Z');
select public.svc_put_weather_cache(35.7, 139.7, '[]', null, '2026-12-27T15:00:00Z');
select public.svc_put_weather_cache(1.3, 103.8, '[{"t":"2026-12-27T13:00:00Z","c":31,"s":null}]', 'lm2', '2026-12-27T16:00:00Z');
select is((select count(*)::int || '/' || max(steps->0->>'c') || '/' || max(last_modified)
             from public.svc_weather_cache('[{"lat":1.3,"lon":103.8}]')), '1/31/lm2', 'a second put replaces the row');
select is((select count(*)::int from public.svc_weather_cache('[{"lat":1.3,"lon":103.8},{"lat":35.7,"lon":139.7},{"lat":0,"lon":0}]')),
          2, 'only the cells asked for and cached come back');

-- 304
select public.svc_put_weather_cache(1.3, 103.8, null, null, '2026-12-27T18:00:00Z');
select is((select (steps->0->>'c') || '/' || last_modified || '/' || (next_fetch_at = '2026-12-27T18:00:00Z')::text
             from public.svc_weather_cache('[{"lat":1.3,"lon":103.8}]')), '31/lm2/true', '304 keeps the steps and moves next_fetch_at');
select lives_ok($$select public.svc_put_weather_cache(9, 9, null, null, now())$$, '304 for an unknown cell does nothing');
reset role;
select is((select count(*)::int from private.weather_cache), 2, 'and adds no row');

-- clean-up: one paired person uses 1.3/103.8, nobody uses 35.7/139.7 or 51.5/-0.1
insert into auth.users (id, email) values
  ('00000000-0000-0000-0054-00000000000a', 'w54a@example.test'),
  ('00000000-0000-0000-0054-00000000000b', 'w54b@example.test');
insert into public.couples (id, status) values ('00000000-0000-0000-0054-0000000000c1', 'active');
insert into public.couple_members (couple_id, user_id, role) values
  ('00000000-0000-0000-0054-0000000000c1', '00000000-0000-0000-0054-00000000000a', 'owner'),
  ('00000000-0000-0000-0054-0000000000c1', '00000000-0000-0000-0054-00000000000b', 'partner');
update public.profiles set weather_lat = 1.3, weather_lon = 103.8 where id = '00000000-0000-0000-0054-00000000000a';
-- relative to now(), so the day the test runs does not matter
update private.weather_cache set next_fetch_at = now() - interval '1 hour';
insert into private.weather_cache (lat, lon, steps, next_fetch_at) values (51.5, -0.1, '[]', now() + interval '1 hour');
set local role service_role;
select public.svc_clean_weather_cache();
reset role;
select ok(not exists (select 1 from private.weather_cache where lat = 35.7), 'an unused expired cell is gone');
select ok(exists (select 1 from private.weather_cache where lat = 51.5), 'an unused cell stays until its forecast expires');
select ok(exists (select 1 from private.weather_cache where lat = 1.3), 'a used cell stays');

-- timer
select is((select schedule || ' ' || command from cron.job where jobname = 'weather-refresh'),
          '11,41 * * * * select private.call_edge_function(''weather-refresh'')', 'the timer runs at minutes 11 and 41');

select * from finish();
rollback;
