-- Schema: extensions, private schema, enums, tables, indexes, views.
create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------- enums
create type public.couple_status as enum ('pending', 'active', 'archived');
create type public.member_role   as enum ('owner', 'partner');
create type public.vibe_kind     as enum ('missing_you', 'busy', 'need_a_hug', 'ready_to_call', 'sleeping');
create type public.vault_kind    as enum ('bucket', 'gift_idea', 'my_sizes');
create type public.memory_kind   as enum ('photo', 'voice', 'milestone');

-- ---------------------------------------------------------------- helpers
create or replace function private.is_valid_timezone(p_tz text)
returns boolean language sql stable set search_path = '' as
$$ select exists (select 1 from pg_catalog.pg_timezone_names where name = p_tz) $$;

create or replace function private.validate_timezone()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'profiles' then
    if not private.is_valid_timezone(new.timezone) then
      raise exception 'invalid IANA timezone: %', new.timezone using errcode = '23514';
    end if;
  elsif tg_table_name = 'couples' then
    if not private.is_valid_timezone(new.anchor_timezone) then
      raise exception 'invalid IANA timezone: %', new.anchor_timezone using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------- tables
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text check (display_name is null or char_length(display_name) <= 60),
  avatar_path   text,
  timezone      text not null default 'UTC',
  sleep_start   time not null default '23:00',
  sleep_end     time not null default '07:00',
  do_not_wake   boolean not null default false,
  weather_lat   numeric(4,1) check (weather_lat between -90 and 90),
  weather_lon   numeric(4,1) check (weather_lon between -180 and 180),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger profiles_tz before insert or update of timezone on public.profiles
  for each row execute function private.validate_timezone();
create trigger profiles_touch before update on public.profiles
  for each row execute function private.touch_updated_at();

create table public.push_tokens (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  token      text not null,
  platform   text not null check (platform in ('ios', 'android')),
  live_activity_push_to_start_token text,
  created_at timestamptz not null default now(),
  unique (user_id, token)
);

create table public.couples (
  id                      uuid primary key default gen_random_uuid(),
  status                  public.couple_status not null default 'pending',
  invite_code             text check (invite_code is null or invite_code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$'),
  invite_expires_at       timestamptz,
  created_by              uuid references auth.users (id) on delete set null,
  anchor_timezone         text not null default 'UTC',
  next_visit_at           timestamptz,
  reunion_title           text check (reunion_title is null or char_length(reunion_title) <= 80),
  is_premium              boolean not null default false,
  subscribed_by_user_id   uuid references auth.users (id) on delete set null,
  subscription_expires_at timestamptz,
  archived_at             timestamptz,
  version                 int not null default 1,
  created_at              timestamptz not null default now()
);
create unique index couples_pending_invite_code_uq on public.couples (invite_code) where status = 'pending';
create index couples_archived_idx on public.couples (archived_at) where status = 'archived';
create trigger couples_tz before insert or update of anchor_timezone on public.couples
  for each row execute function private.validate_timezone();

create table public.couple_members (
  couple_id uuid not null references public.couples (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  role      public.member_role not null,
  joined_at timestamptz not null default now(),
  left_at   timestamptz,
  primary key (couple_id, user_id)
);
create unique index couple_members_one_active_uq on public.couple_members (user_id) where left_at is null;
create index couple_members_user_idx on public.couple_members (user_id);

create table public.user_entitlements (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  is_active       boolean not null default false,
  expires_at      timestamptz,
  product_id      text,
  store           text,
  period_type     text,
  in_grace_period boolean not null default false,
  updated_at      timestamptz not null default now()
);

create table public.vibe_checkins (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references public.couples (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  vibe       public.vibe_kind not null,
  note       text check (note is null or char_length(note) <= 140),
  created_at timestamptz not null default now()
);
create index vibe_checkins_couple_user_idx on public.vibe_checkins (couple_id, user_id, created_at desc);
create index vibe_checkins_couple_idx on public.vibe_checkins (couple_id, created_at desc);

create view public.latest_vibes with (security_invoker = true) as
  select distinct on (couple_id, user_id) id, couple_id, user_id, vibe, note, created_at
  from public.vibe_checkins
  order by couple_id, user_id, created_at desc;

create table public.daily_prompts (
  id         uuid primary key default gen_random_uuid(),
  body       text not null,
  category   text,
  created_at timestamptz not null default now()
);

create table public.couple_prompts (
  id          uuid primary key default gen_random_uuid(),
  couple_id   uuid not null references public.couples (id) on delete cascade,
  prompt_id   uuid not null references public.daily_prompts (id),
  prompt_date date not null,
  cycle       int  not null default 1,
  created_at  timestamptz not null default now(),
  unique (couple_id, prompt_date),
  -- no repeats; `cycle` increments only after the whole catalog was used (see ensure_today_prompt)
  unique (couple_id, prompt_id, cycle),
  unique (id, couple_id)
);
create index couple_prompts_couple_idx on public.couple_prompts (couple_id, created_at desc);

create table public.prompt_responses (
  id               uuid primary key default gen_random_uuid(),
  couple_prompt_id uuid not null,
  couple_id        uuid not null,
  user_id          uuid not null references auth.users (id) on delete cascade,
  body             text not null check (char_length(body) between 1 and 2000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (couple_prompt_id, user_id),
  foreign key (couple_prompt_id, couple_id) references public.couple_prompts (id, couple_id) on delete cascade
);
create index prompt_responses_couple_idx on public.prompt_responses (couple_id, created_at desc);
create trigger prompt_responses_touch before update on public.prompt_responses
  for each row execute function private.touch_updated_at();

create table public.date_cards (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  description text,
  mode        text not null check (mode in ('apart', 'together')),
  budget      int  not null check (budget between 0 and 3),
  energy      text not null check (energy in ('low', 'med', 'high')),
  created_at  timestamptz not null default now()
);

create table public.date_swipes (
  couple_id uuid not null references public.couples (id) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  card_id   uuid not null references public.date_cards (id) on delete cascade,
  liked     boolean not null,
  swiped_at timestamptz not null default now(),
  primary key (couple_id, user_id, card_id)
);
create index date_swipes_couple_idx on public.date_swipes (couple_id, swiped_at desc);

create table public.date_matches (
  couple_id  uuid not null references public.couples (id) on delete cascade,
  card_id    uuid not null references public.date_cards (id) on delete cascade,
  matched_at timestamptz not null default now(),
  primary key (couple_id, card_id)
);
create index date_matches_couple_idx on public.date_matches (couple_id, matched_at desc);

create table public.vault_items (
  id                     uuid primary key default gen_random_uuid(),
  couple_id              uuid not null references public.couples (id) on delete cascade,
  created_by             uuid not null references auth.users (id) on delete cascade,
  kind                   public.vault_kind not null,
  title                  text not null check (char_length(title) between 1 and 200),
  body                   text,
  secret_gift_for_user_id uuid references auth.users (id) on delete cascade,
  done                   boolean not null default false,
  version                int not null default 1,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint vault_gift_idea_chk check (
    (kind = 'gift_idea' and secret_gift_for_user_id is not null and secret_gift_for_user_id <> created_by)
    or (kind <> 'gift_idea' and secret_gift_for_user_id is null))
);
create index vault_items_couple_idx on public.vault_items (couple_id, created_at desc);

create or replace function private.bump_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  if tg_table_name = 'vault_items' then new.updated_at := now(); end if;
  return new;
end $$;
create trigger vault_items_version before update on public.vault_items
  for each row execute function private.bump_version();

create or replace function private.bump_couple_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.next_visit_at is distinct from old.next_visit_at
     or new.reunion_title is distinct from old.reunion_title
     or new.anchor_timezone is distinct from old.anchor_timezone then
    new.version := old.version + 1;
  else
    new.version := old.version;
  end if;
  return new;
end $$;
create trigger couples_version before update on public.couples
  for each row execute function private.bump_couple_version();

create table public.memories (
  id             uuid primary key default gen_random_uuid(),
  couple_id      uuid not null references public.couples (id) on delete cascade,
  user_id        uuid not null references auth.users (id) on delete cascade,
  kind           public.memory_kind not null,
  storage_path   text,
  caption        text check (caption is null or char_length(caption) <= 500),
  milestone_date date,
  duration_ms    int check (duration_ms is null or duration_ms >= 0),
  created_at     timestamptz not null default now(),
  check (kind = 'milestone' or storage_path is not null)
);
create index memories_couple_idx on public.memories (couple_id, created_at desc);

create table public.call_decks (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  description text,
  is_spicy    boolean not null default false,
  created_at  timestamptz not null default now()
);
create table public.call_cards (
  id         uuid primary key default gen_random_uuid(),
  deck_id    uuid not null references public.call_decks (id) on delete cascade,
  body       text not null,
  position   int not null default 0,
  created_at timestamptz not null default now()
);
create index call_cards_deck_idx on public.call_cards (deck_id, position);

create table public.revenuecat_webhook_events (
  event_id     text primary key,
  type         text,
  app_user_id  text,
  environment  text,
  status       text not null default 'received' check (status in ('received', 'processed', 'failed')),
  attempts     int not null default 0,
  last_error   text,
  payload      jsonb,
  received_at  timestamptz not null default now(),
  processed_at timestamptz
);
create index revenuecat_events_status_idx on public.revenuecat_webhook_events (status, received_at);

create table public.notification_outbox (
  id            uuid primary key default gen_random_uuid(),
  recipient_id  uuid not null references auth.users (id) on delete cascade,
  kind          text not null check (kind in ('vibe','vibe_urgent','prompt_answered','date_match',
                  'memory_added','digest','entitlement_refresh','visit_live_activity')),
  title         text,
  body          text,
  payload       jsonb not null default '{}'::jsonb,
  silent        boolean not null default false,
  collapse_key  text,
  deliver_after timestamptz not null default now(),
  claimed_at    timestamptz,
  sent_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index notification_outbox_due_idx on public.notification_outbox (deliver_after) where sent_at is null;
create index notification_outbox_recipient_idx on public.notification_outbox (recipient_id, created_at desc);

create table private.invite_attempts (
  id         bigint generated always as identity primary key,
  user_id    uuid,
  ip         text,
  created_at timestamptz not null default now()
);
create index invite_attempts_user_idx on private.invite_attempts (user_id, created_at desc);
create index invite_attempts_ip_idx on private.invite_attempts (ip, created_at desc);

-- consumed invite codes: makes join_couple_by_code idempotent / cross-join safe
create table private.invite_tombstones (
  code       text primary key,
  couple_id  uuid not null references public.couples (id) on delete cascade,
  owner_id   uuid,
  created_at timestamptz not null default now()
);

-- profile row for every new auth user
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();
