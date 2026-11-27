-- Uninstall -> reinstall keeps the user's settings (2026-11-27).
-- Private per-user prefs live in their OWN table, not on public.profiles: profiles_select lets the partner read the
-- whole partner row (column grants only restrict writes), so a prefs column there would not be private.
-- Writes go only through set_my_prefs (allow-list merge); the table has no insert/update/delete grant.

create table public.user_prefs (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  prefs      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint user_prefs_object_chk check (jsonb_typeof(prefs) = 'object'),
  constraint user_prefs_size_chk check (octet_length(prefs::text) < 4096)
);
alter table public.user_prefs enable row level security;
grant select on public.user_prefs to authenticated;
create policy user_prefs_select on public.user_prefs for select to authenticated
  using (user_id = (select auth.uid()));

-- Allowed keys (anything else is dropped; an invalid value for a known key is dropped too; JSON null removes a key):
--   look            'system' | 'light' | 'dusk' | 'midnight'
--   calm            boolean   ("Calmer at night")
--   bedtime_look    boolean
--   digest_seen_at  'YYYY-MM-DD' (last "while you slept" digest I dismissed)
--   tips_dismissed  array of up to 20 short strings (<= 40 chars each)
create or replace function public.set_my_prefs(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  cur jsonb; k text; v jsonb; clean_arr jsonb; item jsonb;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p is null or jsonb_typeof(p) <> 'object' then perform private.err('INVALID_PREFS'); end if;
  if octet_length(p::text) > 4096 then perform private.err('PREFS_TOO_LARGE'); end if;
  insert into public.user_prefs (user_id) values (uid) on conflict (user_id) do nothing;
  select prefs into cur from public.user_prefs where user_id = uid for update;
  for k, v in select * from jsonb_each(p) loop
    if k not in ('look', 'calm', 'bedtime_look', 'digest_seen_at', 'tips_dismissed') then continue; end if;
    if jsonb_typeof(v) = 'null' then cur := cur - k; continue; end if;
    if k = 'look' then
      if jsonb_typeof(v) = 'string' and (v #>> '{}') in ('system', 'light', 'dusk', 'midnight') then cur := cur || jsonb_build_object(k, v); end if;
    elsif k in ('calm', 'bedtime_look') then
      if jsonb_typeof(v) = 'boolean' then cur := cur || jsonb_build_object(k, v); end if;
    elsif k = 'digest_seen_at' then
      if jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$' then cur := cur || jsonb_build_object(k, v); end if;
    elsif k = 'tips_dismissed' then
      if jsonb_typeof(v) = 'array' then
        clean_arr := '[]'::jsonb;
        for item in select * from jsonb_array_elements(v) loop
          exit when jsonb_array_length(clean_arr) >= 20;
          if jsonb_typeof(item) = 'string' and char_length(item #>> '{}') between 1 and 40 then clean_arr := clean_arr || jsonb_build_array(item); end if;
        end loop;
        cur := cur || jsonb_build_object(k, clean_arr);
      end if;
    end if;
  end loop;
  update public.user_prefs set prefs = cur, updated_at = now() where user_id = uid;
  return cur;
end $$;

-- "Welcome back" summary for the first sign-in on a new install. Null when I have no active couple.
create or replace function public.get_welcome_back()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; c public.couples; v_partner uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  v_couple := private.active_couple_of(uid);
  if v_couple is null then return null; end if;
  select * into c from public.couples where id = v_couple;
  select user_id into v_partner from public.couple_members where couple_id = v_couple and user_id <> uid and left_at is null limit 1;
  return jsonb_build_object(
    'my_name',       (select display_name from public.profiles where id = uid),
    'partner_name',  (select display_name from public.profiles where id = v_partner),
    'days',          greatest(1, (current_date - c.created_at::date) + 1),
    'pro',           private.is_couple_premium(v_couple),
    'letters',       (select count(*) from public.letters where couple_id = v_couple),
    'doodles',       (select count(*) from public.doodles where couple_id = v_couple),
    'voices',        (select count(*) from public.morning_voices where couple_id = v_couple),
    'prefs_restored', exists (select 1 from public.user_prefs where user_id = uid and prefs <> '{}'::jsonb)
  );
end $$;

revoke all on function public.set_my_prefs(jsonb), public.get_welcome_back() from public, anon;
grant execute on function public.set_my_prefs(jsonb), public.get_welcome_back() to authenticated;
