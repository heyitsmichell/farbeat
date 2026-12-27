-- The storage watch (migration 20261227000065_storage_watch.sql).
begin;
create extension if not exists pgtap with schema extensions;

select plan(51);

-- rights
select ok(not has_function_privilege(r.role, f.fn, 'execute'), r.role || ' cannot execute ' || f.fn)
from unnest(array['anon', 'authenticated']) r(role),
     unnest(array['public.svc_claim_storage_alert()', 'public.svc_finish_storage_alert(text)',
                  'private.check_storage()', 'private.storage_alert_due()', 'private.kick_report_email()']) f(fn);
select ok(has_function_privilege('service_role', f.fn, 'execute'), 'service_role can execute ' || f.fn)
from unnest(array['public.svc_claim_storage_alert()', 'public.svc_finish_storage_alert(text)']) f(fn);
select ok(has_function_privilege('authenticated', 'private.video_sending(uuid)', 'execute')
          and not has_function_privilege('anon', 'private.video_sending(uuid)', 'execute'), 'video_sending: signed in only');
select ok(not has_table_privilege(r.role, 'private.storage_watch', 'select,insert,update,delete'), r.role || ' has no rights on the table')
from unnest(array['anon', 'authenticated', 'service_role']) r(role);

create temp table kicks (n int) on commit drop;
create or replace function private.call_edge_function(p_fn text, p_body jsonb default '{}'::jsonb)
returns void language sql as $f$ insert into kicks values (1) $f$;
delete from private.reports;

-- one file stands for everything stored
insert into storage.objects (bucket_id, name, metadata) values ('videos', 'w57/big', '{"size": 0}');
insert into storage.objects (bucket_id, name) values ('videos', 'w57/no-size');
create function pg_temp.mb(p_mb numeric) returns text language plpgsql as $f$
begin
  update storage.objects set metadata = jsonb_build_object('size', (p_mb * 1048576)::bigint) where name = 'w57/big';
  perform private.check_storage();
  return (select paused::text || ':' || coalesce(alert, '-') from private.storage_watch);
end $f$;

-- thresholds and hysteresis
select is(pg_temp.mb(699), 'false:-', 'under the warning');
select is((select count(*)::int from kicks), 0, 'nothing due, no kick');
select ok((select used_bytes = 699 * 1048576 and checked_at = now() from private.storage_watch), 'sum and time stored');
select is(pg_temp.mb(700), 'false:warning', 'warning at 700');
select is((select count(*)::int from kicks), 1, 'and it kicks');
select is(pg_temp.mb(899), 'false:warning', 'not yet paused');
select is(pg_temp.mb(900), 'true:paused', 'paused at 900');
select is(pg_temp.mb(800), 'true:paused', 'still paused at 800');
select is(pg_temp.mb(799), 'false:warning', 'sending again under 800');
select is(pg_temp.mb(850), 'false:warning', 'and stays on going up again');

-- email rules and claim
select ok(private.storage_alert_due(), 'a warning is due');
set local role service_role;
select is((select alert || ':' || used_mb || ':' || pause_mb from public.svc_claim_storage_alert()), 'warning:850:900', 'claimed');
select is((select count(*)::int from public.svc_claim_storage_alert()), 0, 'not claimed twice');
reset role;
update private.storage_watch set email_claimed_at = now() - interval '11 minutes';
select ok(private.storage_alert_due(), 'a failed send is tried again after 10 minutes');
set local role service_role;
select public.svc_finish_storage_alert('warning');
reset role;
select ok((select emailed_alert = 'warning' and emailed_at = now() and email_claimed_at is null from private.storage_watch), 'finished');
select ok(not private.storage_alert_due(), 'not twice');
update private.storage_watch set emailed_at = now() - interval '8 days';
select ok(private.storage_alert_due(), 'again after 7 days');
update private.storage_watch set emailed_at = now();
select pg_temp.mb(950);
select ok(private.storage_alert_due(), 'paused is news at once');
select public.svc_finish_storage_alert('paused');
select is(pg_temp.mb(750), 'false:warning', 'back to a warning');
select ok(not private.storage_alert_due(), 'which is not news');
update private.storage_watch set emailed_at = now() - interval '8 days';
select ok(private.storage_alert_due(), 'until 7 days later');
select is(pg_temp.mb(10), 'false:-', 'room again');
select ok((select emailed_alert is null and emailed_at is null from private.storage_watch), 'and the email memory is cleared');

-- videos
create function pg_temp.as_user(p_u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_u::text, true);
  execute 'set local role authenticated';
end $f$;
insert into auth.users (id, email)
select ('00000000-0000-0000-0057-00000000000' || c)::uuid, 'w57_' || c || '@example.test' from unnest(array['a','b']) c;
create temp table ctx (code text, couple text) on commit drop;
grant all on ctx to public;
select pg_temp.as_user('00000000-0000-0000-0057-00000000000a');
insert into ctx (code) select invite_code from public.create_invite();
select pg_temp.as_user('00000000-0000-0000-0057-00000000000b');
update ctx set couple = public.join_couple_by_code(code)::text;
reset role;
insert into private.video_testers select couple::uuid from ctx;
create function pg_temp.path(p_n int) returns text language sql as $f$
  select couple || '/00000000-0000-0000-0057-00000000000a/b0000000-0000-0000-0057-00000000000' || p_n || '.mp4' from ctx $f$;
create function pg_temp.send(p_n int) returns uuid language sql as $f$
  select public.send_video(('a0000000-0000-0000-0057-00000000000' || p_n)::uuid, pg_temp.path(p_n), 12000, null, null, true) $f$;

select pg_temp.as_user('00000000-0000-0000-0057-00000000000a');
select is(public.get_video_state() - 'premium', '{"enabled": true, "paused": false, "can_send": true, "kept": 0}'::jsonb, 'state keys');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('videos', pg_temp.path(1)), ('videos', pg_temp.path(2))$$, 'uploading works');
select lives_ok($$select pg_temp.send(1)$$, 'sending works');
reset role;
select pg_temp.mb(900);
select pg_temp.as_user('00000000-0000-0000-0057-00000000000a');
select is((public.get_video_state()->>'paused')::boolean, true, 'the state says paused, also for a test couple');
select is((select string_agg(k, ',' order by k) from jsonb_object_keys(public.get_video_state()) k),
          'can_send,enabled,kept,paused,premium', 'no key lost');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('videos', pg_temp.path(3))$$, '42501', null, 'uploading is refused');
select throws_ok($$select pg_temp.send(2)$$, 'P0001', 'VIDEO_PAUSED', 'sending is refused');
select is(pg_temp.send(1), 'a0000000-0000-0000-0057-000000000001'::uuid, 'a replay still returns its id');
select is((select count(*)::int from public.get_videos()), 1, 'reading works');
select lives_ok($$select public.keep_video('a0000000-0000-0000-0057-000000000001')$$, 'keeping works');
select pg_temp.as_user('00000000-0000-0000-0057-00000000000b');
select is((select count(*)::int from storage.objects where name = pg_temp.path(1)), 1, 'the partner can still watch');
reset role;

-- timer
select is((select schedule || ' ' || command from cron.job where jobname = 'storage-watch'),
          '*/10 * * * * select private.check_storage()', 'the timer is registered');

select * from finish();
rollback;
