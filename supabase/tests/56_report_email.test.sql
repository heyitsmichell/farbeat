-- The email about new reports (migration 20261227000064_report_email.sql).
begin;
create extension if not exists pgtap with schema extensions;

select plan(32);

-- rights
select ok(not has_function_privilege(r.role, f.fn, 'execute'), r.role || ' cannot execute ' || f.fn)
from unnest(array['anon', 'authenticated']) r(role),
     unnest(array['public.svc_claim_report_emails()', 'public.svc_finish_report_emails(uuid[])',
                  'private.report_emails_due()', 'private.kick_report_email()']) f(fn);
select ok(has_function_privilege('service_role', f.fn, 'execute'), 'service_role can execute ' || f.fn)
from unnest(array['public.svc_claim_report_emails()', 'public.svc_finish_report_emails(uuid[])']) f(fn);

delete from private.reports;
create function pg_temp.add(p_n int, p_reason text, p_age interval) returns void language sql as $f$
  insert into private.reports (id, couple_id, kind, reason, note, created_at)
  values (('00000000-0000-0000-0056-' || lpad(p_n::text, 12, '0'))::uuid, gen_random_uuid(), 'person', p_reason, 'private', now() - p_age)
$f$;

-- due rules
select ok(not private.report_emails_due(), 'no reports, nothing due');
select pg_temp.add(1, 'hurtful', '2 hours');
select ok(private.report_emails_due(), 'a new report is due');
update private.reports set emailed_at = now() - interval '6 days';
select ok(not private.report_emails_due(), 'not again within 7 days');
update private.reports set emailed_at = now() - interval '8 days';
select ok(private.report_emails_due(), 'again after 7 days');
update private.reports set handled_at = now();
select ok(not private.report_emails_due(), 'a handled report is not due');
select pg_temp.add(2, null, '1 hour');
update private.reports set emailed_at = now() - interval '9 minutes' where handled_at is not null;
select ok(not private.report_emails_due(), '10 minutes between emails');
update private.reports set emailed_at = now() - interval '11 minutes' where handled_at is not null;
select ok(private.report_emails_due(), 'due after the gap');
update private.reports set email_claimed_at = now() - interval '9 minutes' where handled_at is null;
select ok(not private.report_emails_due(), 'a running claim blocks');
update private.reports set email_claimed_at = now() - interval '11 minutes' where handled_at is null;
select ok(private.report_emails_due(), 'a stale claim does not');

-- claim: 1 is handled, 2 is new, 3 is a reminder, 4 is about a minor and newest
select pg_temp.add(3, 'other', '20 days');
update private.reports set emailed_at = now() - interval '8 days' where id::text like '%03';
select pg_temp.add(4, 'minor', '1 minute');
set local role service_role;
create temp table got on commit drop as select row_number() over () as n, c.* from public.svc_claim_report_emails() c;
select is((select string_agg(right(id::text, 1) || ':' || reminder || ':' || open_total, ',' order by n) from got),
          '4:false:3,3:true:3,2:false:3', 'minor first, then oldest; reminder and total');
select is((select count(*)::int from public.svc_claim_report_emails()), 0, 'not claimed twice');

-- a failed send finishes nothing: the claim stays and runs out by itself
reset role;
select ok(not private.report_emails_due(), 'after a failure: not due at once');
create temp table kicks (n int) on commit drop;
create or replace function private.call_edge_function(p_fn text, p_body jsonb default '{}'::jsonb)
returns void language sql as $f$ insert into kicks values (1) $f$;
select pg_temp.add(5, null, '0');
select is((select count(*)::int from kicks), 0, 'a new report during the wait does not kick');
update private.reports set email_claimed_at = now() - interval '11 minutes' where email_claimed_at is not null;
select ok(private.report_emails_due(), 'due again after 10 minutes');
select private.kick_report_email();
select is((select count(*)::int from kicks), 1, 'and the timer kicks');
delete from private.reports where id::text like '%05';

-- finish
set local role service_role;
select is((select count(*)::int from public.svc_claim_report_emails()), 3, 'claimed again');
select public.svc_finish_report_emails((select array_agg(id) from got));
reset role;
select is((select count(*)::int from private.reports
            where handled_at is null and email_claimed_at is null and emailed_at = now()), 3, 'sent: marked');

select is((select string_agg(k, ',' order by k) from (select jsonb_object_keys(to_jsonb(g) - 'n') k from got g limit 6) x),
          'created_at,id,kind,open_total,reason,reminder', 'no personal columns');

-- limit
delete from private.reports;
select pg_temp.add(n, 'other', n * interval '1 minute') from generate_series(1, 55) n;
set local role service_role;
select is((select count(*)::int || '/' || max(open_total) from public.svc_claim_report_emails()), '50/55', 'at most 50');
reset role;

-- a report is saved when the kick fails
create or replace function private.kick_report_email() returns void language plpgsql as $f$ begin raise exception 'boom'; end $f$;
select lives_ok($$select pg_temp.add(100, null, '0')$$, 'insert survives a failing kick');
select ok(exists (select 1 from private.reports where id::text like '%100'), 'and the report is saved');

-- timer
select is((select schedule || ' ' || command from cron.job where jobname = 'report-email'),
          '7,22,37,52 * * * * select private.kick_report_email()', 'the timer is registered');

select * from finish();
rollback;
