-- 0021: app_config. One row (id = 1) the app reads on launch to decide: ok, update available, update required, maintenance.
-- Readable by anyone (the app checks before sign-in). No client writes: edit it with the service role / SQL editor only.
create table if not exists public.app_config (
  id integer primary key default 1 check (id = 1),
  min_version_ios text not null default '1.0.0',
  min_version_android text not null default '1.0.0',
  latest_version_ios text not null default '1.0.0',
  latest_version_android text not null default '1.0.0',
  maintenance boolean not null default false,
  maintenance_message text,
  updated_at timestamptz not null default now()
);

alter table public.app_config enable row level security;

drop policy if exists app_config_read on public.app_config;
create policy app_config_read on public.app_config for select to anon, authenticated using (true);

revoke all on public.app_config from anon, authenticated;
grant select on public.app_config to anon, authenticated;

insert into public.app_config (id) values (1) on conflict (id) do nothing;
