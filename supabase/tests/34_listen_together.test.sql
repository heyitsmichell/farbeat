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
create function tests.as_anon() returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims','{"role":"anon"}',true);
  perform set_config('request.jwt.claim.sub','',true);
  execute 'set local role anon';
end $$;
create function tests.as_admin() returns void language plpgsql as $$ begin execute 'reset role'; end $$;
create function tests.mkuser(p_id uuid,p_name text) returns void language plpgsql as $$ begin
  insert into auth.users(id,email) values(p_id,p_name||'@listen.test');
  update public.profiles set display_name=p_name,timezone='UTC',sleep_start='00:00',sleep_end='00:00' where id=p_id; -- never asleep, so pushes keep their body at any hour
end $$;

select plan(105);
select ok((select relrowsecurity from pg_class where oid='public.listen_rooms'::regclass),'rooms use RLS');
select ok((select relrowsecurity from pg_class where oid='public.listen_queue'::regclass),'queue uses RLS');
select ok((select relrowsecurity from pg_class where oid='public.listen_sessions'::regclass),'sessions use RLS');
select ok((select relrowsecurity from pg_class where oid='public.listen_plays'::regclass),'plays use RLS');
select ok((select relrowsecurity from pg_class where oid='public.listen_hearts'::regclass),'hearts use RLS');
select ok(not has_table_privilege('authenticated','public.listen_plays','select'),'clients cannot select plays');
select ok(not has_table_privilege('authenticated','public.listen_hearts','select'),'clients cannot select hearts');
select is(private.notify_category('listen_invite'),'doodles'::text,'listen invite category');
select is(private.notify_category('listen_date'),'rituals'::text,'listen date category');
select ok((private.listen_next_at(1,'20:00','Asia/Singapore','2026-12-11 00:00+00') at time zone 'Asia/Singapore')::time='20:00'::time,'Singapore reminder uses local time');
select ok(extract(dow from private.listen_next_at(1,'20:00','Asia/Singapore','2026-12-11 00:00+00') at time zone 'Asia/Singapore')=1,'Singapore reminder uses local weekday');
select ok((private.listen_next_at(1,'20:00','America/New_York','2026-03-07 12:00+00') at time zone 'America/New_York')::time='20:00'::time,'New York reminder respects DST zone');
select ok(private.listen_next_at(1,'20:00','America/New_York','2026-03-07 12:00+00')='2026-03-10 00:00+00','New York next instant crosses the DST change');

select tests.mkuser('00000000-0000-0000-0000-000000000041','listenA');
select tests.mkuser('00000000-0000-0000-0000-000000000042','listenB');
select tests.mkuser('00000000-0000-0000-0000-000000000043','listenSolo');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select tests.setv('invite',(select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-000000000042');
select tests.setv('couple',public.join_couple_by_code(tests.v('invite'))::text);
select tests.as_user('00000000-0000-0000-0000-000000000041');

select lives_ok($$select public.queue_add('94100000-0000-0000-0000-000000000001','abcdefghijk','First song',null,'from me')$$,'first queue add works');
select is(public.queue_add('94100000-0000-0000-0000-000000000001','abcdefghijk','First song',null,'from me')::text,'94100000-0000-0000-0000-000000000001','queue add replay is idempotent');
select throws_ok($$select public.queue_add('94100000-0000-0000-0000-000000000002','abcdefghijk','Duplicate',null,null)$$,'P0001','ALREADY_QUEUED','duplicate videos are rejected');
select throws_ok($$select public.queue_add(null,'bcdefghijkl','Bad id',null,null)$$,'P0001','INVALID_ARGS','missing client id is rejected');
select throws_ok($$select public.queue_add('94100000-0000-0000-0000-000000000002','bcdefghijkl','Bad thumb','https://example.com/a.jpg',null)$$,'P0001','INVALID_ARGS','non YouTube thumbnail is rejected');
select throws_ok($$select public.queue_add('94100000-0000-0000-0000-000000000002','bcdefghijkl','Bad note',null,E'line1\nline2')$$,'P0001','INVALID_ARGS','newline note is rejected');
select throws_ok($$select public.queue_add('94100000-0000-0000-0000-000000000002','bcdefghijkl','Second song',null,null)$$,'P0001','NOT_YOUR_PICK','pick turn passes to partner');
select is(public.listen_pass_pick()::text,'00000000-0000-0000-0000-000000000041','caller can take a skipped pick');
select lives_ok($$select public.queue_add('94100000-0000-0000-0000-000000000002','bcdefghijkl','Second song',null,null)$$,'caller adds after taking pick');
select tests.as_user('00000000-0000-0000-0000-000000000042');
select is(public.listen_pass_pick()::text,'00000000-0000-0000-0000-000000000041','current picker passes to the other member');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select lives_ok($$select public.queue_add('94100000-0000-0000-0000-000000000003','cdefghijklm','Third song',null,null)$$,'partner can add after pick passes');
select tests.as_user('00000000-0000-0000-0000-000000000042');
select throws_ok($$select public.queue_remove('94100000-0000-0000-0000-000000000001')$$,'P0001','INVALID_ARGS','only the adder can remove');
select lives_ok($$select public.queue_move('94100000-0000-0000-0000-000000000003',1)$$,'either partner can move a queue item');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select lives_ok($$select public.queue_remove('94100000-0000-0000-0000-000000000001')$$,'adder can remove a queue item');
select is((select min(position)::int from public.listen_queue),1,'queue positions are renumbered from one');
select lives_ok($t$do $body$ declare i int; v_pick uuid; begin
  for i in 101..148 loop
    select next_pick into v_pick from public.listen_rooms where couple_id=tests.v('couple')::uuid;
    if v_pick is distinct from auth.uid() then perform public.listen_pass_pick(); end if;
    select next_pick into v_pick from public.listen_rooms where couple_id=tests.v('couple')::uuid;
    if v_pick is distinct from auth.uid() then perform public.listen_pass_pick(); end if;
    perform public.queue_add(('94100000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,lpad(i::text,11,'0'),'Extra '||i,null,null);
  end loop;
end $body$$t$,'queue accepts items up to the 50 item cap');
select throws_ok($$select public.queue_add('94100000-0000-0000-0000-000000000149','14900000000','One too many',null,null)$$,'P0001','QUEUE_FULL','51st queued item is rejected');
select tests.setv('session',public.start_listen(false)->>'session_id');
select tests.as_user('00000000-0000-0000-0000-000000000042');
select is(public.start_listen(false)->>'session_id',tests.v('session'),'second member joins the open session');
select ok(private.listen_open(tests.v('couple')::uuid),'open session is available to realtime');
select lives_ok($$select public.listen_mark(tests.v('session')::uuid,'94100000-0000-0000-0000-000000000002','played')$$,'listen mark snapshots and removes a queue item');
select lives_ok($$select public.listen_mark(tests.v('session')::uuid,'94100000-0000-0000-0000-000000000002','played')$$,'listen mark is idempotent across partners');
select tests.as_admin();
select is((select count(*)::int from public.listen_plays where session_id=tests.v('session')::uuid),1,'one play snapshot is stored');
select tests.as_user('00000000-0000-0000-0000-000000000042');
select is((public.end_listen(tests.v('session')::uuid)->'plays'->0->>'title'),'Second song','end returns the play snapshot');
select tests.setv('ended',public.end_listen(tests.v('session')::uuid)->>'ended_at');
select is(public.end_listen(tests.v('session')::uuid)->>'ended_at',tests.v('ended'),'end listen is idempotent');
select ok(not private.listen_open(tests.v('couple')::uuid),'ended session closes realtime access');
select throws_ok($$select public.listen_mark(tests.v('session')::uuid,'94100000-0000-0000-0000-000000000003','played')$$,'P0001','LISTEN_NOT_OPEN','closed session cannot record a play');
select throws_ok($$select public.listen_heart(tests.v('session')::uuid,'abcdefghijk',1000)$$,'P0001','PRO_REQUIRED','hearts require Pro');
select throws_ok($$select public.save_listen_to_soundtrack(tests.v('session')::uuid)$$,'P0001','PRO_REQUIRED','saving requires Pro');
select throws_ok($$select public.listen_history()$$,'P0001','PRO_REQUIRED','history requires Pro');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select lives_ok($$select public.set_listen_date(1,'20:00')$$,'first member gets one free listening date');
select ok((select free and tz_owner='00000000-0000-0000-0000-000000000041' from public.listen_dates where couple_id=tests.v('couple')::uuid),'free date uses the caller zone');
select throws_ok($$select public.set_listen_date(2,'20:00')$$,'P0001','PRO_REQUIRED','second date by the same person requires Pro');
select tests.as_user('00000000-0000-0000-0000-000000000042');
select lives_ok($$select public.set_listen_date(2,'20:00')$$,'free listening date is per person');
select ok((select free and tz_owner='00000000-0000-0000-0000-000000000042' from public.listen_dates where couple_id=tests.v('couple')::uuid),'partner free date uses their zone');
select throws_ok($$select public.listen_jam('https://example.com/jam/abc')$$,'P0001','INVALID_ARGS','invalid Spotify Jam URL is rejected');
select lives_ok($$select public.listen_jam('https://open.spotify.com/jam/abc123')$$,'valid Spotify Jam link sends an invite');
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-000000000041',true,now()+interval '30 days','couple_pro_monthly','app_store','normal',false);
insert into public.listen_sessions(id,couple_id,started_by,started_at,ended_at)
values('94100000-0000-0000-0000-000000000201',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000041',now()-interval '1 hour',now());
insert into public.listen_plays(session_id,couple_id,queue_id,video_id,title,thumb,note,added_by,outcome,played_at) values
('94100000-0000-0000-0000-000000000201',tests.v('couple')::uuid,'94100000-0000-0000-0000-000000000202','abcdefghijk','Played song',null,'note','00000000-0000-0000-0000-000000000041','played',now()-interval '2 minutes'),
('94100000-0000-0000-0000-000000000201',tests.v('couple')::uuid,'94100000-0000-0000-0000-000000000203','bcdefghijkl','Skipped song',null,null,'00000000-0000-0000-0000-000000000042','skipped',now()-interval '1 minute');
update public.listen_dates set next_at=now()+interval '7 minutes',last_reminded_at=null where couple_id=tests.v('couple')::uuid;
select lives_ok($$select private.enqueue_listen_dates()$$,'date reminder cron runs');
select ok(not (select active from public.listen_dates where couple_id=tests.v('couple')::uuid),'free date deactivates after one reminder');
select is((select count(*)::int from public.notification_outbox where kind='listen_date' and collapse_key='listen_date:'||tests.v('couple')),2,'date reminder notifies both members');
select lives_ok($$select private.enqueue_listen_dates()$$,'repeat date reminder cron is safe');
select is((select count(*)::int from public.notification_outbox where kind='listen_date' and collapse_key='listen_date:'||tests.v('couple')),2,'date reminder is enqueued once');
-- The reminder names the date's own time, not the time the cron happened to run.
update public.listen_dates set active=true,free=false,last_reminded_at=null,next_at=date_trunc('minute',now())+interval '7 minutes' where couple_id=tests.v('couple')::uuid;
select tests.setv('due',(select next_at::text from public.listen_dates where couple_id=tests.v('couple')::uuid));
select lives_ok($$select private.enqueue_listen_dates()$$,'cron runs for a paid date due in 7 minutes');
select ok(exists(select 1 from public.notification_outbox where kind='listen_date' and collapse_key='listen_date:'||tests.v('couple')
  and body='At '||lower(to_char(tests.v('due')::timestamptz at time zone 'UTC','FMHH12:MI am'))||'. Start your call, then open the room.'),
  'reminder names the date time, not the cron run time');
select ok((select next_at>tests.v('due')::timestamptz and extract(dow from next_at at time zone 'UTC')=weekday and (next_at at time zone 'UTC')::time=local_time from public.listen_dates where couple_id=tests.v('couple')::uuid),'reminded date moves to its next weekly slot');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select is(public.save_listen_to_soundtrack('94100000-0000-0000-0000-000000000201'),1,'save copies played songs only');
select is(public.save_listen_to_soundtrack('94100000-0000-0000-0000-000000000201'),0,'saving a session is idempotent');
select ok((select sender_id='00000000-0000-0000-0000-000000000041' and recipient_id='00000000-0000-0000-0000-000000000042' and provider='youtube' and opened_at is not null from public.songs where title='Played song'),'saved song keeps its adder and is not new');
select ok(jsonb_array_length(public.listen_history())>0,'Pro history returns ended sessions');
-- Pro lapses: a paid date is moved on quietly, so a renewal later does not fire a stale reminder.
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-000000000041',false,now()-interval '1 day','couple_pro_monthly','app_store','normal',false);
update public.listen_dates set active=true,free=false,last_reminded_at=null,next_at=now()-interval '3 days' where couple_id=tests.v('couple')::uuid;
select tests.setv('sent',(select count(*)::text from public.notification_outbox where kind='listen_date'));
select lives_ok($$select private.enqueue_listen_dates()$$,'cron runs for a lapsed couple');
select is((select count(*)::text from public.notification_outbox where kind='listen_date'),tests.v('sent'),'lapsed paid date sends nothing');
select ok((select next_at>now() from public.listen_dates where couple_id=tests.v('couple')::uuid),'lapsed paid date moves to its next slot');
select public.svc_apply_entitlement('00000000-0000-0000-0000-000000000041',true,now()+interval '30 days','couple_pro_monthly','app_store','normal',false);
select tests.as_user('00000000-0000-0000-0000-000000000041');
select tests.as_admin();
insert into public.listen_sessions(id,couple_id,started_by,started_at)
values('94100000-0000-0000-0000-000000000301',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000041',now()-interval '3 hours');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select tests.setv('session2',public.start_listen(false)->>'session_id');
select ok(tests.v('session2')<>'94100000-0000-0000-0000-000000000301','expired room starts a fresh session');
select ok((select ended_at=started_at+interval '2 hours' from public.listen_sessions where id='94100000-0000-0000-0000-000000000301'),'stale session is closed at its two hour deadline');
select tests.as_user('00000000-0000-0000-0000-000000000043');
select throws_ok($$select public.start_listen(false)$$,'P0001','NOT_PAIRED','unpaired user cannot start a room');
select lives_ok($$select public.listen_clock()$$,'clock sync only requires authentication');
select throws_ok($$select public.end_listen('94100000-0000-0000-0000-000000000201')$$,'P0001','NOT_PAIRED','unpaired end is rejected');
select throws_ok($$select public.queue_add('94100000-0000-0000-0000-000000000401','40100000000','Solo',null,null)$$,'P0001','NOT_PAIRED','unpaired queue add is rejected');
select throws_ok($$select public.queue_remove('94100000-0000-0000-0000-000000000001')$$,'P0001','NOT_PAIRED','unpaired queue remove is rejected');
select throws_ok($$select public.queue_move('94100000-0000-0000-0000-000000000001',1)$$,'P0001','NOT_PAIRED','unpaired queue move is rejected');
select throws_ok($$select public.listen_pass_pick()$$,'P0001','NOT_PAIRED','unpaired pick pass is rejected');
select throws_ok($$select public.listen_mark('94100000-0000-0000-0000-000000000201','94100000-0000-0000-0000-000000000001','played')$$,'P0001','NOT_PAIRED','unpaired play mark is rejected');
select throws_ok($$select public.listen_heart('94100000-0000-0000-0000-000000000201','abcdefghijk',1)$$,'P0001','NOT_PAIRED','unpaired heart is rejected');
select throws_ok($$select public.save_listen_to_soundtrack('94100000-0000-0000-0000-000000000201')$$,'P0001','NOT_PAIRED','unpaired save is rejected');
select throws_ok($$select public.listen_history()$$,'P0001','NOT_PAIRED','unpaired history is rejected');
select throws_ok($$select public.set_listen_date(1,'20:00')$$,'P0001','NOT_PAIRED','unpaired date set is rejected');
select throws_ok($$select public.clear_listen_date()$$,'P0001','NOT_PAIRED','unpaired date clear is rejected');
select throws_ok($$select public.listen_jam('https://open.spotify.com/jam/abc123')$$,'P0001','NOT_PAIRED','unpaired Jam is rejected');
select tests.as_anon();
select throws_ok($$select public.listen_clock()$$,'42501','permission denied for function listen_clock','anonymous access is revoked');
select throws_ok($$select public.start_listen(false)$$,'42501','permission denied for function start_listen','anon cannot start a room');
select throws_ok($$select public.end_listen('94100000-0000-0000-0000-000000000201')$$,'42501','permission denied for function end_listen','anon cannot end a room');
select throws_ok($$select public.queue_add('94100000-0000-0000-0000-000000000402','40200000000','Anon',null,null)$$,'42501','permission denied for function queue_add','anon cannot add to queue');
select throws_ok($$select public.queue_remove('94100000-0000-0000-0000-000000000001')$$,'42501','permission denied for function queue_remove','anon cannot remove queue songs');
select throws_ok($$select public.queue_move('94100000-0000-0000-0000-000000000001',1)$$,'42501','permission denied for function queue_move','anon cannot move queue songs');
select throws_ok($$select public.listen_pass_pick()$$,'42501','permission denied for function listen_pass_pick','anon cannot pass picks');
select throws_ok($$select public.listen_mark('94100000-0000-0000-0000-000000000201','94100000-0000-0000-0000-000000000001','played')$$,'42501','permission denied for function listen_mark','anon cannot mark plays');
select throws_ok($$select public.listen_heart('94100000-0000-0000-0000-000000000201','abcdefghijk',1)$$,'42501','permission denied for function listen_heart','anon cannot send hearts');
select throws_ok($$select public.save_listen_to_soundtrack('94100000-0000-0000-0000-000000000201')$$,'42501','permission denied for function save_listen_to_soundtrack','anon cannot save sessions');
select throws_ok($$select public.listen_history()$$,'42501','permission denied for function listen_history','anon cannot read history');
select throws_ok($$select public.set_listen_date(1,'20:00')$$,'42501','permission denied for function set_listen_date','anon cannot set dates');
select throws_ok($$select public.clear_listen_date()$$,'42501','permission denied for function clear_listen_date','anon cannot clear dates');
select throws_ok($$select public.listen_jam('https://open.spotify.com/jam/abc123')$$,'42501','permission denied for function listen_jam','anon cannot send Jam links');
-- Another couple cannot see or touch this couple's room.
select tests.as_admin();
select tests.mkuser('00000000-0000-0000-0000-000000000044','listenC');
select tests.mkuser('00000000-0000-0000-0000-000000000045','listenD');
select tests.as_user('00000000-0000-0000-0000-000000000044');
select tests.setv('invite2',(select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-000000000045');
select tests.setv('couple2',public.join_couple_by_code(tests.v('invite2'))::text);
select is((select count(*)::int from public.listen_queue where couple_id=tests.v('couple')::uuid),0,'other couple cannot read the queue');
select is((select count(*)::int from public.listen_sessions where couple_id=tests.v('couple')::uuid),0,'other couple cannot read sessions');
select is((select count(*)::int from public.listen_dates where couple_id=tests.v('couple')::uuid),0,'other couple cannot read the date');
select is((select count(*)::int from public.listen_rooms where couple_id=tests.v('couple')::uuid),0,'other couple cannot read the room');
select throws_ok($$select public.queue_move('94100000-0000-0000-0000-000000000003',1)$$,'P0001','INVALID_ARGS','other couple cannot move a queue item');
select throws_ok($$select public.end_listen(tests.v('session2')::uuid)$$,'P0001','LISTEN_NOT_OPEN','other couple cannot end the session');
-- ADR-023: after unpair, each person reads only the listen rows they authored.
select tests.as_admin();
insert into public.listen_sessions(id,couple_id,started_by,started_at,ended_at)
values('94100000-0000-0000-0000-000000000501',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042',now()-interval '1 hour',now()-interval '30 minutes');
select tests.as_user('00000000-0000-0000-0000-000000000041');
select public.unpair_couple();
select is((select count(*)::int from public.listen_sessions where couple_id=tests.v('couple')::uuid and started_by='00000000-0000-0000-0000-000000000042'),0,'after unpair I cannot read sessions my ex started');
select ok((select count(*) from public.listen_sessions where couple_id=tests.v('couple')::uuid and started_by='00000000-0000-0000-0000-000000000041')>0,'after unpair I still read sessions I started');
select is((select count(*)::int from public.listen_rooms where couple_id=tests.v('couple')::uuid),0,'after unpair the room is not readable');
select is((select count(*)::int from public.listen_dates where couple_id=tests.v('couple')::uuid),0,'after unpair I cannot read the date my ex set');
select tests.as_user('00000000-0000-0000-0000-000000000042');
select is((select count(*)::int from public.listen_dates where couple_id=tests.v('couple')::uuid),1,'after unpair the person who set the date still reads it');
select * from finish();
rollback;
