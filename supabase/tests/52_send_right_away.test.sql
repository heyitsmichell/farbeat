-- Notifications go out right after they are written; the timer only calls when something waits
-- (migration 20261227000060_send_right_away.sql).
begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
-- calls to notify-dispatch so far
create function tests.calls() returns int language sql as $f$
  select count(*)::int from private.edge_calls where fn = 'notify-dispatch'
$f$;
-- forget the calls and the once-per-transaction mark
create function tests.reset() returns void language plpgsql as $f$
begin
  delete from private.edge_calls;
  perform set_config('farbeat.dispatch_called', '', true);
end $f$;
-- p_n outbox rows; "ago" values are how far in the past
create function tests.add(p_n int default 1, p_key text default null, p_kind text default 'tap',
                          p_after interval default '0', p_attempts int default 0, p_claimed_ago interval default null,
                          p_sent boolean default false, p_created_ago interval default '0')
returns void language sql as $f$
  insert into public.notification_outbox (recipient_id, kind, collapse_key, deliver_after, attempts, claimed_at, sent_at, created_at)
  select '00000000-0000-0000-0052-00000000000a', p_kind, p_key, now() + p_after, p_attempts, now() - p_claimed_ago,
         case when p_sent then now() end, now() - p_created_ago
  from generate_series(1, p_n)
$f$;

select plan(32);

insert into auth.users (id, email) values ('00000000-0000-0000-0052-00000000000a', 'w52a@example.test');
delete from public.notification_outbox;
delete from vault.secrets where name in ('project_url', 'cron_secret');
select tests.reset();

-- without the secrets
select lives_ok($$select tests.add(p_key => 'nosecret')$$, 'insert works without the secrets');
select is(tests.calls(), 0, 'and nothing is called');

do $$ begin
  perform vault.create_secret('http://127.0.0.1:9', 'project_url');
  perform vault.create_secret('test-only', 'cron_secret');
end $$;

-- the trigger
select tests.reset();
select tests.add();
select is(tests.calls(), 1, 'a due notification calls once');
select tests.add();
select is(tests.calls(), 1, 'a second insert in the same transaction does not call again');
select set_config('farbeat.dispatch_called', '', true);
select tests.add(3);
select is(tests.calls(), 2, 'one statement with 3 rows calls once');

select tests.reset();
select tests.add(p_after => interval '1 hour');
select is(tests.calls(), 0, 'no call for a future row');
select tests.add(p_kind => 'entitlement_refresh');
select is(tests.calls(), 0, 'no call for entitlement_refresh');
select tests.add(p_sent => true);
select is(tests.calls(), 0, 'no call for an already sent row');

-- due_notifications
delete from public.notification_outbox;
select set_config('farbeat.dispatch_called', '1', true);
select tests.add(2);
select tests.add(p_after => interval '1 hour');
select tests.add(p_sent => true);
select tests.add(p_attempts => 6);
select tests.add(p_claimed_ago => interval '1 minute');
select tests.add(p_kind => 'entitlement_refresh');
select is(private.due_notifications(), 2, 'future, sent, given up, just claimed and entitlement_refresh are ignored');
select tests.add(p_claimed_ago => interval '6 minutes', p_attempts => 5);
select is(private.due_notifications(), 3, 'a claim 6 minutes old (and attempts 5) counts');
select is(private.due_notifications(2), 2, 'p_max limits the count');
select is(private.due_notifications(-1), 0, 'a negative p_max counts nothing');

-- dispatch_due_notifications
delete from public.notification_outbox;
select tests.reset();
select is(private.dispatch_due_notifications(), 0, 'nothing waiting returns 0');
select is(tests.calls(), 0, 'nothing waiting makes no call');
select set_config('farbeat.dispatch_called', '1', true);
select tests.add();
create temp table r (n int);
insert into r select private.dispatch_due_notifications();
select is((select n from r) || '/' || tests.calls(), '1/1', 'one waiting: one call');
select tests.add(100);
delete from private.edge_calls; delete from r;
insert into r select private.dispatch_due_notifications();
select is((select n from r) || '/' || tests.calls(), '2/2', '101 waiting: two calls');
select tests.add(1399);
delete from private.edge_calls; delete from r;
insert into r select private.dispatch_due_notifications();
select is((select n from r) || '/' || tests.calls(), '10/10', '1500 waiting: ten calls at most');

-- clean_job_leftovers (explicit runid: postgres may not use cron.runid_seq)
delete from public.notification_outbox;
select tests.add(p_key => 'old-given-up', p_attempts => 6, p_created_ago => interval '15 days');
select tests.add(p_key => 'new-given-up', p_attempts => 6, p_created_ago => interval '13 days');
select tests.add(p_key => 'old-untried', p_created_ago => interval '20 days');
insert into cron.job_run_details (runid, username, command, status, start_time, end_time) values
  (-521, 'postgres', 'w52-old', 'succeeded', now() - interval '8 days', now() - interval '8 days'),
  (-522, 'postgres', 'w52-new', 'succeeded', now() - interval '6 days', now() - interval '6 days');
select private.clean_job_leftovers();
select is((select string_agg(collapse_key, ',' order by collapse_key) from public.notification_outbox),
          'new-given-up,old-untried', 'only the given-up row older than 14 days is deleted');
select is((select string_agg(command, ',') from cron.job_run_details where command like 'w52-%'),
          'w52-new', 'job history older than 7 days is deleted');

-- no client access
select ok(not has_function_privilege(r.role, f.fn, 'execute'), r.role || ' cannot execute ' || f.fn)
from unnest(array['anon', 'authenticated']) r(role),
     unnest(array['private.due_notifications(int)', 'private.dispatch_due_notifications()',
                  'private.trg_dispatch_new_notifications()', 'private.clean_job_leftovers()']) f(fn);

-- indexes and timers
select is((select count(*)::int from pg_indexes where schemaname = 'public' and indexname in
            ('listen_plays_couple_idx', 'listen_hearts_couple_idx', 'game_moves_couple_idx',
             'visit_items_couple_idx', 'visit_fund_entries_couple_idx')), 5, 'the five couple_id indexes exist');
select is((select command from cron.job where jobname = 'notify-dispatch'),
          'select private.dispatch_due_notifications()', 'the minute timer runs the dispatcher');
select is((select command from cron.job where jobname = 'job-leftovers'),
          'select private.clean_job_leftovers()', 'the cleaning timer exists');

-- a failing call never undoes the insert (last: the function stays broken until the rollback)
create or replace function private.call_edge_function(p_fn text, p_body jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $f$
begin raise exception 'w52 broken'; end $f$;
select tests.reset();
select lives_ok($$select tests.add(p_key => 'broken')$$, 'insert works when the call throws');
select is((select count(*)::int from public.notification_outbox where collapse_key = 'broken'), 1, 'and the row is there');

select * from finish();
rollback;
