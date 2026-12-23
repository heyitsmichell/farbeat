begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
create table tests.ctx (k text primary key, v text);
grant all on tests.ctx to public;
create function tests.setv(k text, v text) returns void language sql as $$
  insert into tests.ctx values (k,v) on conflict(k) do update set v=excluded.v
$$;
create function tests.v(p_k text) returns text language sql as $$ select v from tests.ctx where k=p_k $$;
create function tests.as_user(p uuid) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims',json_build_object('sub',p,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',p::text,true);
  execute 'set local role authenticated';
end $$;
create function tests.as_admin() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
create function tests.mkuser(p_id uuid,p_name text) returns void language plpgsql as $$ begin
  insert into auth.users(id,email) values(p_id,p_name||'@listen-fixes.test');
  update public.profiles set display_name=p_name,timezone='UTC',sleep_start='00:00',sleep_end='00:00' where id=p_id;
end $$;

select plan(37);
select ok(private.is_valid_timezone('UTC'),'UTC is an accepted timezone');
select ok(not private.is_valid_timezone('Mars/Olympus'),'unknown timezones are rejected');
select is(private.listen_next_at(1,'20:00','Mars/Olympus',now()),null::timestamptz,'next-slot calculation refuses an invalid timezone');
select ok(exists(select 1 from pg_indexes where schemaname='public' and indexname='listen_sessions_started_by_started_at_idx'),'daily session cap has a started-by time index');
select ok(exists(select 1 from pg_indexes where schemaname='public' and indexname='listen_sessions_history_cursor_idx'),'history cursor has a matching index');
select ok(exists(select 1 from information_schema.columns where table_schema='private' and table_name='listen_queue_adds' and column_name='couple_id')
  and exists(select 1 from pg_indexes where schemaname='private' and indexname='listen_queue_adds_couple_user_client_uq'),'queue receipts include their couple scope');

select tests.mkuser('00000000-0000-0000-0000-000000000041','fixA');
select tests.mkuser('00000000-0000-0000-0000-000000000042','fixB');
select tests.mkuser('00000000-0000-0000-0000-000000000043','fixC');
select tests.mkuser('00000000-0000-0000-0000-000000000044','fixD');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select tests.setv('invite1',(select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-000000000042');
select tests.setv('couple1',public.join_couple_by_code(tests.v('invite1'))::text);
select tests.as_user('00000000-0000-0000-0000-000000000043');
select tests.setv('invite2',(select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-000000000044');
select tests.setv('couple2',public.join_couple_by_code(tests.v('invite2'))::text);

select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-000000000041',true,now()+interval '30 days','couple_pro_monthly','app_store','normal',false);
insert into public.listen_sessions(id,couple_id,started_by,started_at,ended_at)
select ('94300000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,tests.v('couple2')::uuid,
  '00000000-0000-0000-0000-000000000043',date_trunc('day',now())+interval '12 hours',
  date_trunc('day',now())+interval '12 hours'
from generate_series(1,20) i;
select tests.as_user('00000000-0000-0000-0000-000000000043');
select throws_ok($$select public.start_listen(false)$$,'P0001','RATE_LIMITED','the 21st daily session start is rejected');

select tests.as_user('00000000-0000-0000-0000-000000000041');
select tests.setv('session',public.start_listen(false)->>'session_id');
select tests.as_admin();
insert into public.listen_rooms(couple_id,next_pick) values(tests.v('couple1')::uuid,'00000000-0000-0000-0000-000000000041')
  on conflict(couple_id) do update set next_pick=excluded.next_pick;
insert into private.listen_queue_adds(user_id,couple_id,client_id)
values('00000000-0000-0000-0000-000000000041',tests.v('couple2')::uuid,'94300000-0000-0000-0000-000000000001');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select is(public.queue_add('94300000-0000-0000-0000-000000000001','abcdefghijk','Scoped receipt',null,null)::text,
  '94300000-0000-0000-0000-000000000001','another couple receipt does not replay into this couple');
select ok(exists(select 1 from public.listen_queue where id='94300000-0000-0000-0000-000000000001'
  and couple_id=tests.v('couple1')::uuid),'queue add creates the item in the active couple');
select tests.as_user('00000000-0000-0000-0000-000000000042');
select lives_ok($$select public.listen_mark(tests.v('session')::uuid,'94300000-0000-0000-0000-000000000001','played')$$,
  'the other partner can mark a queued song');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select lives_ok($$select public.listen_mark(tests.v('session')::uuid,'94300000-0000-0000-0000-000000000001','skipped')$$,
  'the other partner can replay a completed mark');
select tests.as_admin();
select is((select count(*)::int from public.listen_plays where session_id=tests.v('session')::uuid
  and queue_id='94300000-0000-0000-0000-000000000001'),1,'partner replay does not add another play');
select is((select outcome from public.listen_plays where session_id=tests.v('session')::uuid
  and queue_id='94300000-0000-0000-0000-000000000001'),'played'::text,'partner replay does not change the original outcome');

select tests.as_user('00000000-0000-0000-0000-000000000041');
select lives_ok($$select public.listen_heart(tests.v('session')::uuid,'abcdefghijk',0)$$,'Pro member can send a heart');
select tests.as_admin();
select is((select count(*)::int from public.listen_hearts where session_id=tests.v('session')::uuid
  and user_id='00000000-0000-0000-0000-000000000041'),1,'successful heart is stored');
insert into public.listen_hearts(session_id,couple_id,video_id,user_id,position_ms)
select tests.v('session')::uuid,tests.v('couple1')::uuid,'abcdefghijk','00000000-0000-0000-0000-000000000041',0
from generate_series(1,299);
select tests.as_user('00000000-0000-0000-0000-000000000041');
select throws_ok($$select public.listen_heart(tests.v('session')::uuid,'abcdefghijk',1)$$,'P0001','RATE_LIMITED',
  'the 301st heart in a session is rejected');
select tests.as_admin();
select is((select count(*)::int from public.listen_hearts where session_id=tests.v('session')::uuid
  and user_id='00000000-0000-0000-0000-000000000041'),300,'rejected heart does not exceed the cap');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select lives_ok($$select public.end_listen(tests.v('session')::uuid)$$,'open session can be ended');
select throws_ok($$select public.listen_heart(tests.v('session')::uuid,'abcdefghijk',1)$$,'P0001','LISTEN_NOT_OPEN',
  'heart after end is rejected');

select tests.as_admin();
insert into public.listen_sessions(id,couple_id,started_by,started_at,ended_at) values
('94300000-0000-0000-0000-000000000050',tests.v('couple1')::uuid,'00000000-0000-0000-0000-000000000041',now()-interval '1 hour',now()),
('94300000-0000-0000-0000-000000000051',tests.v('couple1')::uuid,'00000000-0000-0000-0000-000000000041',now()-interval '1 hour',now());
insert into public.listen_plays(session_id,couple_id,queue_id,video_id,title,thumb,added_by,outcome,played_at) values
('94300000-0000-0000-0000-000000000050',tests.v('couple1')::uuid,'94300000-0000-0000-0000-000000000052',
  'abcdefghijk','Null artwork',null,'00000000-0000-0000-0000-000000000041','played',now()-interval '2 minutes'),
('94300000-0000-0000-0000-000000000050',tests.v('couple1')::uuid,'94300000-0000-0000-0000-000000000053',
  'bcdefghijkl','i1 artwork','https://i1.ytimg.com/vi/bcdefghijkl/sddefault.jpg',
  '00000000-0000-0000-0000-000000000041','played',now()-interval '1 minute');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select is(public.save_listen_to_soundtrack('94300000-0000-0000-0000-000000000050'),2,
  'save includes played songs with null and accepted i1 artwork');
select is(public.save_listen_to_soundtrack('94300000-0000-0000-0000-000000000050'),0,'repeat save is idempotent');
select tests.as_admin();
select is((select count(*)::int from public.songs where title in ('Null artwork','i1 artwork')),2,'both played songs reach Our soundtrack');
select is((select art_url from public.songs where title='Null artwork'),
  'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg'::text,'missing art gets the safe YouTube fallback');
select is((select art_url from public.songs where title='i1 artwork'),
  'https://i1.ytimg.com/vi/bcdefghijkl/sddefault.jpg'::text,'accepted i1 artwork is preserved');
select ok((select saved_at is not null from public.listen_sessions where id='94300000-0000-0000-0000-000000000050'),
  'saved timestamp is set after all played songs are included');

insert into public.listen_sessions(id,couple_id,started_by,started_at,ended_at,began_at) values
('94300000-0000-0000-0000-000000000070',tests.v('couple1')::uuid,'00000000-0000-0000-0000-000000000041',now()-interval '1 hour',now()+interval '1 day',now()-interval '1 hour'),
('94300000-0000-0000-0000-000000000071',tests.v('couple1')::uuid,'00000000-0000-0000-0000-000000000041',now()-interval '1 hour',now()+interval '1 day',now()-interval '1 hour');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select tests.setv('history_first',(public.listen_history(1,null,null)->0)->>'session_id');
select tests.setv('history_end',(public.listen_history(1,null,null)->0)->>'ended_at');
select is(tests.v('history_first'),'94300000-0000-0000-0000-000000000071','history ties order by descending session id');
select is((public.listen_history(1,tests.v('history_end')::timestamptz,tests.v('history_first')::uuid)->0)->>'session_id',
  '94300000-0000-0000-0000-000000000070','tuple cursor returns the tied row on the next page');

select tests.as_admin();
insert into public.listen_dates(couple_id,weekday,local_time,tz_owner,created_by,free,active,next_at)
values(tests.v('couple1')::uuid,
  extract(dow from ((now()+interval '7 minutes') at time zone 'UTC'))::int,
  ((now()+interval '7 minutes') at time zone 'UTC')::time,
  '00000000-0000-0000-0000-000000000041','00000000-0000-0000-0000-000000000041',true,true,now()-interval '1 day');
alter table public.profiles disable trigger profiles_tz;
update public.profiles set timezone='Mars/Olympus' where id='00000000-0000-0000-0000-000000000043';
alter table public.profiles enable trigger profiles_tz;
insert into public.listen_dates(couple_id,weekday,local_time,tz_owner,created_by,free,active,next_at)
values(tests.v('couple2')::uuid,
  extract(dow from ((now()+interval '7 minutes') at time zone 'UTC'))::int,
  ((now()+interval '7 minutes') at time zone 'UTC')::time,
  '00000000-0000-0000-0000-000000000043','00000000-0000-0000-0000-000000000043',true,true,now()+interval '7 minutes');
select tests.as_user('00000000-0000-0000-0000-000000000044');
select throws_ok($$update public.profiles set timezone='Mars/Olympus' where id='00000000-0000-0000-0000-000000000044'$$,
  '23514','invalid IANA timezone: Mars/Olympus','profile writes reject an unknown timezone');
select tests.as_admin();
select lives_ok($$select private.enqueue_listen_dates()$$,'invalid timezone row does not stop the reminder worker');
select is((select count(*)::int from public.notification_outbox where kind='listen_date'
  and collapse_key='listen_date:'||tests.v('couple1')),2,'stale date advances and sends its upcoming slot');
select is((select count(*)::int from public.notification_outbox where kind='listen_date'
  and collapse_key='listen_date:'||tests.v('couple2')),0,'bad timezone couple is skipped');
select ok((select not active from public.listen_dates where couple_id=tests.v('couple1')::uuid),
  'free reminder deactivates after successful delivery');

select public.svc_apply_entitlement('00000000-0000-0000-0000-000000000041',false,now()-interval '1 day','couple_pro_monthly','app_store','normal',false);
update public.listen_dates set weekday=extract(dow from ((now()+interval '7 minutes') at time zone 'UTC'))::int,
  local_time=((now()+interval '7 minutes') at time zone 'UTC')::time,tz_owner='00000000-0000-0000-0000-000000000041',
  free=false,active=true,next_at=now()+interval '7 minutes',last_reminded_at=null
where couple_id=tests.v('couple1')::uuid;
select tests.setv('lapsed_notices',(select count(*)::text from public.notification_outbox
  where kind='listen_date' and collapse_key='listen_date:'||tests.v('couple1')));
select lives_ok($$select private.enqueue_listen_dates()$$,'lapsed Pro date with a slot seven minutes ahead is handled');
select is((select count(*)::text from public.notification_outbox where kind='listen_date'
  and collapse_key='listen_date:'||tests.v('couple1')),tests.v('lapsed_notices'),'lapsed Pro date is advanced quietly');
select ok((select next_at>now()+interval '1 day' from public.listen_dates where couple_id=tests.v('couple1')::uuid),
  'lapsed date advances beyond its upcoming slot');

insert into public.listen_sessions(id,couple_id,started_by,started_at,ended_at)
values('94300000-0000-0000-0000-000000000090',tests.v('couple1')::uuid,
  '00000000-0000-0000-0000-000000000041',now()-interval '4 days',now()-interval '3 days');
insert into private.listen_end_summaries(session_id,summary)
values('94300000-0000-0000-0000-000000000090','{"session_id":"94300000-0000-0000-0000-000000000090"}'::jsonb);
insert into private.listen_write_attempts(user_id,kind,created_at)
values('00000000-0000-0000-0000-000000000041','listen_mark',now()-interval '3 days');
insert into private.listen_queue_adds(user_id,couple_id,client_id,created_at)
values('00000000-0000-0000-0000-000000000041',tests.v('couple1')::uuid,
  '94300000-0000-0000-0000-000000000091',now()-interval '3 days');
insert into private.listen_jam_attempts(user_id,created_at)
values('00000000-0000-0000-0000-000000000041',now()-interval '3 days');
select lives_ok($$select private.purge_listen_ledgers()$$,'two-day ledger purge runs');
select ok(not exists(select 1 from private.listen_write_attempts where created_at<now()-interval '2 days')
  and not exists(select 1 from private.listen_queue_adds where created_at<now()-interval '2 days')
  and not exists(select 1 from private.listen_jam_attempts where created_at<now()-interval '2 days')
  and not exists(select 1 from private.listen_end_summaries where session_id='94300000-0000-0000-0000-000000000090'),
  'old attempts and idempotency receipts are purged');

select * from finish();
rollback;
