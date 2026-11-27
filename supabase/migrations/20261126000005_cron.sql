-- pg_cron + pg_net scheduling. Guarded: skipped silently where extensions are unavailable.
-- Secrets are read from Vault: 'project_url' (e.g. https://<ref>.supabase.co) and 'cron_secret' (= CRON_SECRET).
-- Locally set them with:  select vault.create_secret('http://kong:8000', 'project_url');
--                         select vault.create_secret('<secret>', 'cron_secret');

create or replace function private.call_edge_function(p_fn text, p_body jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    return;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'project_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'cron_secret';
  if v_url is null or v_secret is null then return; end if;
  perform net.http_post(
    url := v_url || '/functions/v1/' || p_fn,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    body := p_body,
    timeout_milliseconds := 5000);
end $$;
revoke all on function private.call_edge_function(text, jsonb) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
  end if;
exception when others then
  raise notice 'pg_cron/pg_net unavailable: %', sqlerrm;
end $$;

do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping schedules';
    return;
  end if;
  perform cron.schedule('notify-dispatch', '* * * * *', $c$select private.call_edge_function('notify-dispatch')$c$);
  perform cron.schedule('webhook-retry', '*/5 * * * *',
    $c$select private.call_edge_function('webhook-retry')$c$);
  perform cron.schedule('purge-archived', '17 3 * * *', $c$select private.call_edge_function('purge-archived')$c$);
  perform cron.schedule('visit-live-activity', '*/15 * * * *', $c$select private.enqueue_visit_live_activities()$c$);
  perform cron.schedule('housekeeping', '29 4 * * *', $c$
    delete from private.invite_attempts where created_at < now() - interval '2 days';
    delete from private.invite_tombstones where created_at < now() - interval '2 days';
    delete from public.notification_outbox where sent_at < now() - interval '14 days'$c$);
exception when others then
  raise notice 'cron scheduling skipped: %', sqlerrm;
end $$;
