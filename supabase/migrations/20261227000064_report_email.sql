-- An email to the operator when a report is waiting (docs/CONTRACT-report-email-2026-12-27.md).
-- Gmail's daily limit is shared with the sign-in codes, so at most one email per 10 minutes.

alter table private.reports add column emailed_at timestamptz, add column email_claimed_at timestamptz;

create function private.report_emails_due()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.reports r
                  where r.handled_at is null and (r.emailed_at is null or r.emailed_at < now() - interval '7 days'))
     and not exists (select 1 from private.reports r
                      where r.emailed_at > now() - interval '10 minutes'
                         or r.email_claimed_at > now() - interval '10 minutes')
$$;

create function private.kick_report_email()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.report_emails_due() then
    perform private.call_edge_function('report-email');
  end if;
end $$;

-- A report is saved whatever happens to the email; the timer tries again.
create function private.on_report_inserted()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform private.kick_report_email();
  exception when others then
    raise warning 'report email kick failed (%)', sqlstate;
  end;
  return null;
end $$;

create trigger reports_email after insert on private.reports
  for each statement execute function private.on_report_inserted();

create function public.svc_claim_report_emails()
returns table (id uuid, kind text, reason text, created_at timestamptz, reminder boolean, open_total int)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform pg_advisory_xact_lock(hashtextextended('report-email', 0));
  if not private.report_emails_due() then return; end if;
  return query
    with picked as (
      select r.id from private.reports r
       where r.handled_at is null and (r.emailed_at is null or r.emailed_at < now() - interval '7 days')
       order by (r.reason is distinct from 'minor'), r.created_at
       limit 50
    ), claimed as (
      update private.reports r set email_claimed_at = now()
        from picked p where r.id = p.id
      returning r.id, r.kind, r.reason, r.created_at, r.emailed_at is not null as reminder
    )
    select c.id, c.kind, c.reason, c.created_at, c.reminder,
           (select count(*)::int from private.reports o where o.handled_at is null)
      from claimed c
     order by (c.reason is distinct from 'minor'), c.created_at;
end $$;

-- Only after a successful send. A failed one leaves the claim to run out, so new reports cannot make us
-- log in to Gmail again and again.
create function public.svc_finish_report_emails(p_ids uuid[])
returns void language sql security definer set search_path = '' as $$
  update private.reports r
     set email_claimed_at = null, emailed_at = now()
   where r.id = any (p_ids)
$$;

revoke all on function private.report_emails_due(), private.kick_report_email(), private.on_report_inserted()
  from public, anon, authenticated;
revoke all on function public.svc_claim_report_emails(), public.svc_finish_report_emails(uuid[])
  from public, anon, authenticated;
grant execute on function public.svc_claim_report_emails(), public.svc_finish_report_emails(uuid[])
  to service_role;

-- ---------------------------------------------------------------- timer (same name = replaced)
do $$
begin
  if to_regnamespace('cron') is null then
    raise notice 'pg_cron not installed; skipping schedules';
    return;
  end if;
  begin
    execute 'select cron.schedule($1,$2,$3)' using 'report-email','7,22,37,52 * * * *','select private.kick_report_email()';
  exception when others then
    raise exception 'report-email cron registration failed: %', sqlerrm;
  end;
end $$;
