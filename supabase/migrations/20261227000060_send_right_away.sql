-- Notifications go out right after they are written, not at the next full minute (QA-P2-293), the timer only
-- calls the server when something waits, old job history is cleaned (QA-P2-294), and five tables get a
-- couple_id index (QA-P2-295).

-- ---------------------------------------------------------------- what waits to be sent
-- Same conditions as svc_claim_due_notifications. Counts up to p_max, so a long queue stays cheap to look at.
create or replace function private.due_notifications(p_max int default 1000)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from (
    select 1 from public.notification_outbox o
    where o.sent_at is null and o.deliver_after <= now()
      and o.kind <> 'entitlement_refresh'
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and o.attempts < 6
    limit greatest(p_max, 0)) d
$$;
revoke all on function private.due_notifications(int) from public, anon, authenticated;

-- The minute timer: catches digests, retries and lost calls. One call sends at most 100, so a longer queue
-- gets up to 10 calls at once (the claim skips rows another call holds).
create or replace function private.dispatch_due_notifications()
returns int language plpgsql security definer set search_path = '' as $$
declare v_calls int := ceil(private.due_notifications(1000) / 100.0)::int;
begin
  for i in 1 .. v_calls loop
    perform private.call_edge_function('notify-dispatch');
  end loop;
  return v_calls;
end $$;
revoke all on function private.dispatch_due_notifications() from public, anon, authenticated;

-- ---------------------------------------------------------------- send right away
-- pg_net sends after commit, so the server always finds the row. Once per transaction. A problem here must
-- never undo the heart, letter or video that wrote the row: the timer sends it within a minute instead.
create or replace function private.trg_dispatch_new_notifications()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('farbeat.dispatch_called', true), '') = '1' then return null; end if;
  if exists (select 1 from new_rows n
             where n.sent_at is null and n.deliver_after <= now() and n.kind <> 'entitlement_refresh') then
    perform private.call_edge_function('notify-dispatch');
    perform set_config('farbeat.dispatch_called', '1', true);
  end if;
  return null;
exception when others then
  raise warning 'notify-dispatch not called: %', sqlerrm;
  return null;
end $$;
revoke all on function private.trg_dispatch_new_notifications() from public, anon, authenticated;

drop trigger if exists notification_outbox_dispatch on public.notification_outbox;
create trigger notification_outbox_dispatch after insert on public.notification_outbox
  referencing new table as new_rows
  for each statement execute function private.trg_dispatch_new_notifications();

-- ---------------------------------------------------------------- cleaning
-- Notifications given up after 6 tries were never deleted (housekeeping only deletes sent ones).
create or replace function private.clean_job_leftovers()
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notification_outbox
   where sent_at is null and attempts >= 6 and created_at < now() - interval '14 days';
  if to_regclass('cron.job_run_details') is not null then
    execute 'delete from cron.job_run_details where coalesce(end_time, start_time) < now() - interval ''7 days''';
  end if;
end $$;
revoke all on function private.clean_job_leftovers() from public, anon, authenticated;

-- ---------------------------------------------------------------- indexes
create index if not exists listen_plays_couple_idx       on public.listen_plays (couple_id);
create index if not exists listen_hearts_couple_idx      on public.listen_hearts (couple_id);
create index if not exists game_moves_couple_idx         on public.game_moves (couple_id);
create index if not exists visit_items_couple_idx        on public.visit_items (couple_id);
create index if not exists visit_fund_entries_couple_idx on public.visit_fund_entries (couple_id);

-- ---------------------------------------------------------------- timers (same name = replaced)
do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping schedules';
    return;
  end if;
  begin
    execute 'select cron.schedule($1,$2,$3)' using 'notify-dispatch','* * * * *','select private.dispatch_due_notifications()';
    execute 'select cron.schedule($1,$2,$3)' using 'job-leftovers','23 4 * * *','select private.clean_job_leftovers()';
  exception when others then
    raise exception 'notify-dispatch cron registration failed: %', sqlerrm;
  end;
end $$;
