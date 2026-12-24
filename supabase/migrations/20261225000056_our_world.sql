-- Phase 3d: Our world (the memories map). See docs/CONTRACT-map-3d-2026-12-24.md.
-- Clients get no table access: every read and write goes through the RPCs below. Cities only: homes are rounded to
-- 0.1 degree and places to 0.01 by their column types, so nothing more precise can ever be stored.
-- Off for everyone (app_config.map_enabled) except couples listed in private.map_testers.

alter table public.app_config
  add column map_enabled boolean not null default false,
  -- photo memories a Free couple may have; 0 = Pro only. Turn on only when the app shrinks photos before upload.
  add column free_photo_memories int not null default 0 check (free_photo_memories between 0 and 1000);
create table private.map_testers (couple_id uuid primary key references public.couples (id) on delete cascade);
alter table private.map_testers enable row level security;
revoke all on private.map_testers from public, anon, authenticated;

-- ---------------------------------------------------------------- tables
-- A home belongs to one couple, so a later partner never inherits it.
create table public.home_cities (
  couple_id  uuid not null references public.couples (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  city_id    int not null check (city_id > 0),
  label      text not null check (char_length(label) between 1 and 80),
  region     text check (char_length(region) <= 120),
  lat        numeric(3,1) not null check (lat between -90 and 90),
  lon        numeric(4,1) not null check (lon between -180 and 180),
  hidden     boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (couple_id, user_id)
);
create index home_cities_user_idx on public.home_cities (user_id);

-- One row per time. A pin on the map is every row with the same city and kind.
create table public.places (
  id         uuid primary key,
  couple_id  uuid not null references public.couples (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  city_id    int not null check (city_id > 0),
  label      text not null check (char_length(label) between 1 and 80),
  region     text check (char_length(region) <= 120),
  lat        numeric(4,2) not null check (lat between -90 and 90),
  lon        numeric(5,2) not null check (lon between -180 and 180),
  kind       text not null check (kind in ('been','someday')),
  month      date check (extract(day from month) = 1),
  note       text check (char_length(note) <= 200),
  visit_id   uuid unique references public.visits (id) on delete cascade,   -- the city of that visit
  removed_at timestamptz,                                                   -- taken off the map; Undo clears it
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (id, couple_id),
  check (kind = 'been' or (month is null and visit_id is null))
);
create index places_couple_idx on public.places (couple_id, city_id, kind);
create index places_creator_idx on public.places (created_by, created_at);
create index places_removed_idx on public.places (removed_at) where removed_at is not null;

alter table public.home_cities enable row level security;
alter table public.places      enable row level security;
revoke all on public.home_cities, public.places from public, anon, authenticated;
grant all on public.home_cities, public.places to service_role;

-- The app may still write its own memories directly, so the key itself keeps a memory inside its own couple.
alter table public.memories add column place_id uuid,
  add constraint memories_place_fk foreign key (place_id, couple_id)
    references public.places (id, couple_id) on delete set null (place_id);
create index memories_place_idx on public.memories (place_id) where place_id is not null;

-- ---------------------------------------------------------------- helpers
create function private.map_on(p_couple uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select c.map_enabled from public.app_config c where c.id = 1), false)
      or exists (select 1 from private.map_testers t where t.couple_id = p_couple)
$$;

-- null = no limit (Pro)
create function private.photo_limit(p_couple uuid)
returns int language sql stable security definer set search_path = '' as $$
  select case when private.is_couple_premium(p_couple) then null
              else greatest(coalesce((select c.free_photo_memories from public.app_config c where c.id = 1), 0),
                            case when exists (select 1 from private.map_testers t where t.couple_id = p_couple) then 50 else 0 end) end
$$;
-- By file, not by kind: the author can still write `kind` directly.
create function private.photos_used(p_couple uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.memories m where m.couple_id = p_couple and m.storage_path is not null
$$;

-- caller, couple and switch, then the shared lock order (couples row, then the couple's lock) and the daily write cap
create function private.map_writer(p_user uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_couple uuid;
begin
  select o_couple into v_couple from private.require_pair(p_user);
  if not private.map_on(v_couple) then perform private.err('MAP_OFF'); end if;
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(p_user);
  return v_couple;
end $$;

create type private.city as (city_id int, label text, region text, lat numeric, lon numeric);
create function private.read_city(p jsonb)
returns private.city language plpgsql set search_path = '' as $$
declare r private.city; v_id numeric;
begin
  if p is null or jsonb_typeof(p) <> 'object' or octet_length(p::text) > 1024
     or jsonb_typeof(p -> 'id') is distinct from 'number'
     or jsonb_typeof(p -> 'lat') is distinct from 'number' or jsonb_typeof(p -> 'lon') is distinct from 'number'
     or jsonb_typeof(p -> 'label') is distinct from 'string'
     or coalesce(jsonb_typeof(p -> 'region'), 'null') not in ('string', 'null') then
    perform private.err('INVALID_ARGS');
  end if;
  v_id := (p ->> 'id')::numeric; r.lat := (p ->> 'lat')::numeric; r.lon := (p ->> 'lon')::numeric;
  if v_id <> trunc(v_id) or v_id not between 1 and 2147483647
     or r.lat not between -90 and 90 or r.lon not between -180 and 180 then
    perform private.err('INVALID_ARGS');
  end if;
  r.city_id := v_id::int;
  r.label := private.visit_text(p ->> 'label', 80);
  r.region := private.visit_text(p ->> 'region', 120);
  if r.label is null then perform private.err('INVALID_ARGS'); end if;
  return r;
end $$;

create function private.visit_over(v public.visits)
returns boolean language sql stable set search_path = '' as $$
  select v.status = 'done' or (v.status in ('thinking','booked') and coalesce(v.leave_at <= now(), false))
$$;
-- On the map: not taken off, and a visit's city only once the visit is over.
create function private.place_shown(p public.places)
returns boolean language sql stable security definer set search_path = '' as $$
  select p.removed_at is null
     and (p.visit_id is null or exists (select 1 from public.visits v where v.id = p.visit_id and private.visit_over(v)))
$$;

create function private.place_room(p_couple uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.places where couple_id = p_couple) >= 2000 then perform private.err('LIST_FULL'); end if;
end $$;

create function private.place_month(p_month date)
returns date language plpgsql stable set search_path = '' as $$
begin
  -- one day of slack: it may already be next month where they are
  if p_month > (now() + interval '1 day')::date or p_month < date '1970-01-01' then perform private.err('INVALID_DATE'); end if;
  return date_trunc('month', p_month)::date;
end $$;

-- Says only that something on the map changed: never what, or who did it.
create function private.map_changed(p_couple uuid)
returns void language sql security definer set search_path = '' as $$
  select private.broadcast(p_couple, 'map', '{}'::jsonb)
$$;

-- ---------------------------------------------------------------- RPCs: reading
create function public.get_map_state()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_couple uuid;
begin
  select o_couple into v_couple from private.require_pair((select auth.uid()));
  return jsonb_build_object('enabled', private.map_on(v_couple), 'premium', private.is_couple_premium(v_couple),
    'photo_limit', private.photo_limit(v_couple), 'photos_used', private.photos_used(v_couple));
end $$;

create function public.get_our_world()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_partner uuid;
begin
  select o_couple, o_partner into v_couple, v_partner from private.require_pair(uid);
  if not private.map_on(v_couple) then perform private.err('MAP_OFF'); end if;
  return jsonb_build_object(
    'mine', (select jsonb_build_object('city_id', h.city_id, 'label', h.label, 'region', h.region, 'lat', h.lat, 'lon', h.lon,
                    'hidden', h.hidden, 'weather', (select p.weather_lat is not null from public.profiles p where p.id = uid))
               from public.home_cities h where h.couple_id = v_couple and h.user_id = uid),
    -- a hidden city looks exactly like one that was never picked
    'theirs', (select jsonb_build_object('city_id', h.city_id, 'label', h.label, 'region', h.region, 'lat', h.lat, 'lon', h.lon)
                 from public.home_cities h where h.couple_id = v_couple and h.user_id = v_partner and not h.hidden),
    'places', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'city_id', p.city_id, 'label', p.label, 'region', p.region,
                  'lat', p.lat, 'lon', p.lon, 'kind', p.kind, 'note', p.note, 'created_by', p.created_by, 'visit_id', p.visit_id,
                  'month', coalesce(date_trunc('month', private.visit_local_date(v.arrive_at, v.place_tz))::date, p.month))
                  order by p.created_at, p.id)
                from public.places p left join public.visits v on v.id = p.visit_id
               where p.couple_id = v_couple and private.place_shown(p)), '[]'::jsonb),
    'trip', (select jsonb_build_object('visit_id', v.id, 'place', v.place_label, 'under_way', v.arrive_at <= now(), 'place_id', p.id,
                    'city_id', p.city_id, 'label', p.label, 'region', p.region, 'lat', p.lat, 'lon', p.lon)
               from public.visits v left join public.places p on p.visit_id = v.id and p.removed_at is null
              where v.couple_id = v_couple and v.status in ('thinking','booked') and not private.visit_over(v)),
    -- city and month are free for every visit; nothing else about an older one leaves the server here
    'visits_without_city', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'place', v.place_label,
                  'month', date_trunc('month', private.visit_local_date(v.arrive_at, v.place_tz))::date) order by v.arrive_at desc)
                from public.visits v
               where v.couple_id = v_couple and private.visit_over(v)
                 and not exists (select 1 from public.places p where p.visit_id = v.id and p.removed_at is null)), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- RPCs: homes
create function public.set_home_city(p_city jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; r private.city; h public.home_cities;
begin
  v_couple := private.map_writer(uid);
  r := private.read_city(p_city);
  -- a hidden city stays hidden when it is changed
  insert into public.home_cities as x (couple_id, user_id, city_id, label, region, lat, lon)
  values (v_couple, uid, r.city_id, r.label, r.region, r.lat, r.lon)
  on conflict (couple_id, user_id) do update set city_id = excluded.city_id, label = excluded.label, region = excluded.region,
    lat = excluded.lat, lon = excluded.lon, updated_at = now()
  returning * into h;
  update public.profiles set weather_lat = h.lat, weather_lon = h.lon
   where id = uid and weather_lat is not null and (weather_lat, weather_lon) is distinct from (h.lat, h.lon);
  if found then delete from public.user_weather where user_id = uid; end if; -- the old city's weather
  perform private.map_changed(v_couple);
end $$;

-- null = leave as it is. Works while the map is off, so sharing can always be stopped.
create function public.set_home_options(p_hidden boolean, p_weather boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; h public.home_cities;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  select * into h from public.home_cities where couple_id = v_couple and user_id = uid for update;
  if not found then perform private.err('NOT_FOUND'); end if;
  h.hidden := coalesce(p_hidden, h.hidden);
  if h.hidden and p_weather then perform private.err('INVALID_ARGS'); end if;
  update public.home_cities set hidden = h.hidden, updated_at = now() where couple_id = v_couple and user_id = uid;
  -- The weather position is this same city and the partner's app can read it, so hiding turns it off.
  if h.hidden or p_weather is false then
    update public.profiles set weather_lat = null, weather_lon = null where id = uid;
    delete from public.user_weather where user_id = uid;
  elsif p_weather then
    update public.profiles set weather_lat = h.lat, weather_lon = h.lon where id = uid;
  end if;
  perform private.map_changed(v_couple);
end $$;

-- ---------------------------------------------------------------- RPCs: places
create function private.place_for(p_id uuid, p_couple uuid)
returns public.places language plpgsql security definer set search_path = '' as $$
declare p public.places;
begin
  select * into p from public.places x where x.id = p_id and x.couple_id = p_couple for update;
  if not found or not private.place_shown(p) then perform private.err('NOT_FOUND'); end if;
  return p;
end $$;

create function public.save_place(p_id uuid, p_city jsonb, p_kind text, p_month date, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; r private.city; v_note text; v_month date;
begin
  v_couple := private.map_writer(uid);
  if p_id is null or p_kind is null or p_kind not in ('been','someday') or (p_kind = 'someday' and p_month is not null) then
    perform private.err('INVALID_ARGS');
  end if;
  if exists (select 1 from public.places where id = p_id) then
    if exists (select 1 from public.places where id = p_id and created_by = uid and couple_id = v_couple) then return; end if; -- replay
    perform private.err('ID_CONFLICT');
  end if;
  r := private.read_city(p_city);
  v_note := private.visit_text(p_note, 200, false);
  v_month := private.place_month(p_month);
  perform private.place_room(v_couple);
  insert into public.places (id, couple_id, created_by, city_id, label, region, lat, lon, kind, month, note)
  values (p_id, v_couple, uid, r.city_id, r.label, r.region, r.lat, r.lon, p_kind, v_month, v_note);
  perform private.map_changed(v_couple);
end $$;

-- Either person may edit. The month of a visit's city is the visit's own.
create function public.edit_place(p_id uuid, p_kind text, p_month date, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; p public.places; v_note text; v_month date;
begin
  v_couple := private.map_writer(uid);
  p := private.place_for(p_id, v_couple);
  if p_kind is null or p_kind not in ('been','someday') or (p_kind = 'someday' and p.visit_id is not null) then
    perform private.err('INVALID_ARGS');
  end if;
  v_note := private.visit_text(p_note, 200, false);
  v_month := case when p_kind = 'been' and p.visit_id is null then private.place_month(p_month) end;
  update public.places set kind = p_kind, month = v_month, note = v_note, updated_at = now() where id = p_id;
  perform private.map_changed(v_couple);
end $$;

create function public.remove_place(p_id uuid, p_all boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; p public.places; v_at timestamptz := clock_timestamp();
begin
  v_couple := private.map_writer(uid);
  select * into p from public.places x where x.id = p_id and x.couple_id = v_couple for update;
  if not found then perform private.err('NOT_FOUND'); end if;
  if p.removed_at is not null then return; end if; -- already off: Undo must still find what went together
  if not private.place_shown(p) then perform private.err('NOT_FOUND'); end if;
  update public.places x set removed_at = v_at
   where x.couple_id = v_couple and x.city_id = p.city_id and x.kind = p.kind and private.place_shown(x)
     and (x.id = p_id or coalesce(p_all, false));
  perform private.map_changed(v_couple);
end $$;

create function public.restore_place(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; p public.places;
begin
  v_couple := private.map_writer(uid);
  select * into p from public.places x where x.id = p_id and x.couple_id = v_couple for update;
  if not found then perform private.err('NOT_FOUND'); end if;
  if p.removed_at is null then return; end if;
  update public.places x set removed_at = null
   where x.couple_id = v_couple and x.city_id = p.city_id and x.kind = p.kind and x.removed_at = p.removed_at;
  perform private.map_changed(v_couple);
end $$;

create function public.set_visit_city(p_visit_id uuid, p_city jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; r private.city;
begin
  v_couple := private.map_writer(uid);
  if not exists (select 1 from public.visits v where v.id = p_visit_id and v.couple_id = v_couple and v.status <> 'cancelled') then
    perform private.err('NOT_FOUND');
  end if;
  if p_city is null then
    delete from public.places where visit_id = p_visit_id;
  else
    r := private.read_city(p_city);
    if not exists (select 1 from public.places where visit_id = p_visit_id) then perform private.place_room(v_couple); end if;
    insert into public.places as x (id, couple_id, created_by, city_id, label, region, lat, lon, kind, visit_id)
    values (gen_random_uuid(), v_couple, uid, r.city_id, r.label, r.region, r.lat, r.lon, 'been', p_visit_id)
    on conflict (visit_id) do update set removed_at = null, updated_at = now(),
      created_by = case when x.city_id = excluded.city_id then x.created_by else excluded.created_by end,
      note = case when x.city_id = excluded.city_id then x.note end,
      city_id = excluded.city_id, label = excluded.label, region = excluded.region, lat = excluded.lat, lon = excluded.lon;
  end if;
  perform private.map_changed(v_couple);
end $$;

create function public.set_memory_place(p_memory_id uuid, p_city jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; r private.city; m public.memories; v_place uuid; v_day date;
begin
  v_couple := private.map_writer(uid);
  select * into m from public.memories x where x.id = p_memory_id and x.user_id = uid and x.couple_id = v_couple for update;
  if not found then perform private.err('MEMORY_NOT_FOUND'); end if;
  if p_city is not null then
    r := private.read_city(p_city);
    v_day := coalesce(m.milestone_date, m.created_at::date);
    -- the visit that day, else the same city that month, else a new time in that city
    select p.id into v_place from public.places p left join public.visits v on v.id = p.visit_id
     where p.couple_id = v_couple and p.city_id = r.city_id and p.kind = 'been' and p.removed_at is null
       and ((v.id is null and p.month = date_trunc('month', v_day)::date)
         or (v.status <> 'cancelled' and v_day between private.visit_local_date(v.arrive_at, v.place_tz)
               and private.visit_local_date(coalesce(v.leave_at, v.finished_at, now()), v.place_tz)))
     order by (v.id is null), p.created_at, p.id limit 1;
    if v_place is null then
      perform private.place_room(v_couple);
      v_place := gen_random_uuid();
      insert into public.places (id, couple_id, created_by, city_id, label, region, lat, lon, kind, month)
      values (v_place, v_couple, uid, r.city_id, r.label, r.region, r.lat, r.lon, 'been', date_trunc('month', v_day)::date);
    end if;
  end if;
  update public.memories set place_id = v_place where id = p_memory_id;
  perform private.map_changed(v_couple);
end $$;

-- ---------------------------------------------------------------- triggers
-- An app that knows nothing of cities may change the place of a visit: then the old city no longer fits.
create function private.trg_visit_city_stale()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.places p where p.visit_id = new.id
     and position(lower(p.label) in lower(coalesce(new.place_label, ''))) = 0;
  return null;
end $$;
create trigger visits_city_stale after update of place_label on public.visits
  for each row when (new.place_label is distinct from old.place_label) execute function private.trg_visit_city_stale();

-- Homes and places close by themselves (every call needs an active pair). The weather position sits on the profile,
-- where a later partner could read it. This must never stop someone from leaving.
create function private.trg_couple_weather_off()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    update public.profiles p set weather_lat = null, weather_lon = null
     where p.weather_lat is not null and p.id in (select m.user_id from public.couple_members m where m.couple_id = new.id);
    delete from public.user_weather w where w.user_id in (select m.user_id from public.couple_members m where m.couple_id = new.id);
  exception when others then
    raise warning 'weather off failed: %', sqlerrm;
  end;
  return null;
end $$;
create trigger couples_weather_off after update of status on public.couples
  for each row when (new.status = 'archived' and old.status is distinct from new.status) execute function private.trg_couple_weather_off();

-- ---------------------------------------------------------------- free photo memories
-- From 0023. Only the Pro check changed: a Free couple may add while it is under its limit.
create or replace function public.add_memory(
  p_client_id uuid, p_photo_path text, p_caption text, p_taken_on date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_partner uuid; v_count int; v_limit int;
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
  v_limit := private.photo_limit(v_couple);
  if v_limit is not null then
    -- both partners share the limit
    perform pg_advisory_xact_lock(hashtextextended('memory_limit:' || v_couple::text, 0));
    if private.photos_used(v_couple) >= v_limit then perform private.require_pro(v_couple, 'memories'); end if;
  end if;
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
  return p_client_id;
end $$;

-- 40 files a day leaves room for retries around the 30 memories a day.
create function private.free_photo_allowed(p_couple uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_couple = (select private.get_my_couple_id())
     and private.photos_used(p_couple) < private.photo_limit(p_couple)
     and (select count(*) from storage.objects o
           where o.bucket_id = 'memories' and o.created_at > now() - interval '1 day'
             and o.name like p_couple::text || '/' || (select auth.uid())::text || '/%') < 40
$$;
create policy memories_obj_insert_free on storage.objects for insert to authenticated
  with check (bucket_id = 'memories'
         and (storage.foldername(name))[1] = (select private.get_my_couple_id())::text
         and (storage.foldername(name))[2] = (select auth.uid())::text
         and array_length(storage.foldername(name), 1) = 2
         and lower(name) ~ '\.(jpg|jpeg|png|webp|heic)$'
         and private.free_photo_allowed((select private.get_my_couple_id())));

-- ---------------------------------------------------------------- account deletion (from 0054, plus places)
create or replace function public.svc_delete_user_content(p_user_id uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare v_paths text[];
begin
  select coalesce(array_agg(distinct p), '{}') into v_paths from (
    -- memories.storage_path and profiles.avatar_path are client-writable, so they are NOT used here;
    -- the storage.objects folder match below already covers the user's own files
    select pr.bucket || '/' || pr.name as p from (
      select o.bucket_id as bucket, o.name from storage.objects o
      where (o.bucket_id = 'memories' and (storage.foldername(o.name))[2] = p_user_id::text)
         or (o.bucket_id in ('voices', 'doodles', 'videos') and (storage.foldername(o.name))[2] = p_user_id::text)
         or (o.bucket_id = 'avatars' and (storage.foldername(o.name))[1] = p_user_id::text)) pr
    union all
    select 'voices/' || v.storage_path from public.morning_voices v where v.sender_id = p_user_id
    union all
    select 'doodles/' || d.photo_path from public.doodles d
      where d.sender_id = p_user_id and d.photo_path is not null
  ) s;
  perform private.unpair_user(p_user_id);
  delete from public.vibe_checkins    where user_id = p_user_id;
  delete from public.prompt_responses where user_id = p_user_id;
  delete from public.date_swipes      where user_id = p_user_id;
  delete from public.vault_items      where created_by = p_user_id;
  delete from public.memories         where user_id = p_user_id;
  delete from public.places           where created_by = p_user_id;
  delete from public.home_cities      where user_id = p_user_id;
  delete from public.morning_voices   where sender_id = p_user_id;
  delete from public.videos where sender_id = p_user_id;
  delete from public.doodles          where sender_id = p_user_id;
  delete from public.wish_items       where owner_id = p_user_id;
  delete from public.likes_profile    where user_id = p_user_id;
  delete from public.user_missions    where user_id = p_user_id;
  delete from public.visit_items        where owner_id = p_user_id or created_by = p_user_id;
  delete from public.visit_fund_entries where user_id = p_user_id;
  delete from public.date_kit_likes   where user_id = p_user_id;
  delete from public.date_prep        where user_id = p_user_id;
  -- own dates go; past dates keep their copy, a plan that used one is cancelled
  update public.date_sessions set cancelled_at = now()
   where started_at is null and cancelled_at is null
     and kit_id in (select id from public.date_kits where created_by = p_user_id);
  delete from public.date_kits        where created_by = p_user_id;
  delete from public.push_tokens      where user_id = p_user_id;
  update public.profiles set avatar_path = null where id = p_user_id;
  return v_paths;
end $$;

-- ---------------------------------------------------------------- nightly clean-up
create function private.clean_places()
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.places where removed_at < now() - interval '1 day';
  get diagnostics n = row_count;
  return n;
end $$;
do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping places-clean registration';
    return;
  end if;
  begin
    execute 'select cron.unschedule(jobid) from cron.job where jobname=$1' using 'places-clean';
    execute 'select cron.schedule($1,$2,$3)' using 'places-clean','40 3 * * *','select private.clean_places()';
  exception when others then
    raise exception 'places-clean cron registration failed: %',sqlerrm;
  end;
end $$;

-- ---------------------------------------------------------------- grants
do $$
declare f text;
begin
  foreach f in array array['private.map_on(uuid)','private.photo_limit(uuid)','private.photos_used(uuid)','private.map_writer(uuid)',
    'private.read_city(jsonb)','private.visit_over(public.visits)','private.place_shown(public.places)','private.place_room(uuid)',
    'private.place_month(date)','private.map_changed(uuid)','private.place_for(uuid,uuid)','private.trg_visit_city_stale()',
    'private.trg_couple_weather_off()','private.clean_places()','private.free_photo_allowed(uuid)',
    'public.svc_delete_user_content(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.get_map_state()','public.get_our_world()','public.set_home_city(jsonb)',
    'public.set_home_options(boolean,boolean)','public.save_place(uuid,jsonb,text,date,text)','public.edit_place(uuid,text,date,text)',
    'public.remove_place(uuid,boolean)','public.restore_place(uuid)','public.set_visit_city(uuid,jsonb)',
    'public.set_memory_place(uuid,jsonb)','public.add_memory(uuid,text,text,date)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on function private.free_photo_allowed(uuid) to authenticated; -- used by the storage policy
grant execute on function public.svc_delete_user_content(uuid) to service_role;
