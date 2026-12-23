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
  insert into auth.users(id,email) values(p_id,p_name||'@listen-hardening.test');
  update public.profiles set display_name=p_name,timezone='UTC',sleep_start='00:00',sleep_end='00:00' where id=p_id; -- never asleep, so pushes keep their body at any hour
end $$;

select plan(55);
select ok((select relrowsecurity from pg_class where oid='private.listen_write_attempts'::regclass),'write attempts use RLS');
select ok(not has_table_privilege('authenticated','private.listen_write_attempts','select'),'clients cannot read write attempts');
select ok(exists(select 1 from information_schema.columns where table_schema='private' and table_name='listen_queue_adds' and column_name='client_id'),'queue add ledger stores client ids');
select ok(exists(select 1 from information_schema.columns where table_schema='private' and table_name='listen_queue_adds' and column_name='couple_id')
  and exists(select 1 from pg_indexes where schemaname='private' and indexname='listen_queue_adds_couple_user_client_uq'),'client receipts are scoped to a couple');
select ok(to_regclass('private.listen_end_summaries') is not null and not has_table_privilege('authenticated','private.listen_end_summaries','select'),'end summaries are cached privately');
select ok(not has_table_privilege('anon','private.listen_write_attempts','insert') and not has_table_privilege('authenticated','private.listen_write_attempts','insert'),'clients cannot write attempts');

select tests.mkuser('00000000-0000-0000-0000-000000000042','hardA');
select tests.mkuser('00000000-0000-0000-0000-000000000043','hardB');
select tests.as_user('00000000-0000-0000-0000-000000000042');
select tests.setv('invite',(select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-000000000043');
select tests.setv('couple',public.join_couple_by_code(tests.v('invite'))::text);
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-000000000042',true,now()+interval '30 days','couple_pro_monthly','app_store','normal',false);
select tests.as_user('00000000-0000-0000-0000-000000000042');

select tests.setv('session',public.start_listen(false)->>'session_id');
select throws_ok($$select public.save_listen_to_soundtrack(tests.v('session')::uuid)$$,'P0001','LISTEN_NOT_ENDED','open sessions cannot be saved');
select tests.as_admin();
insert into public.listen_rooms(couple_id,next_pick) values(tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042')
  on conflict(couple_id) do update set next_pick=excluded.next_pick;
select tests.as_user('00000000-0000-0000-0000-000000000042');
select is(public.queue_add('94200000-0000-0000-0000-000000000001','abcdefghijk','Retry song',null,null)::text,'94200000-0000-0000-0000-000000000001','queue add accepts a new client id');
select lives_ok($$select public.listen_mark(tests.v('session')::uuid,'94200000-0000-0000-0000-000000000001','played')$$,'mark removes the queued item');
select tests.setv('pick_after_mark',(select next_pick::text from public.listen_rooms where couple_id=tests.v('couple')::uuid));
select is(public.queue_add('94200000-0000-0000-0000-000000000001','abcdefghijk','Retry song',null,null)::text,'94200000-0000-0000-0000-000000000001','same client id replays after removal');
select is((select count(*)::int from public.listen_queue where id='94200000-0000-0000-0000-000000000001'),0,'retry does not reinsert the played item');
select is((select next_pick::text from public.listen_rooms where couple_id=tests.v('couple')::uuid),tests.v('pick_after_mark'),'retry does not pass the pick again');
select tests.setv('ended_summary',public.end_listen(tests.v('session')::uuid)::text);

select tests.as_admin();
insert into public.listen_sessions(id,couple_id,started_by,started_at,began_at)
values('94200000-0000-0000-0000-000000000010',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042',now()-interval '3 hours',now()-interval '3 hours');
select tests.as_user('00000000-0000-0000-0000-000000000042');
select ok(exists(select 1 from jsonb_array_elements(public.listen_history()) h where h->>'session_id'='94200000-0000-0000-0000-000000000010'
  and (h->>'ended_at')::timestamptz=(select started_at+interval '2 hours' from public.listen_sessions where id='94200000-0000-0000-0000-000000000010')),'history includes an expired unended session with canonical end');
select tests.setv('expired_summary',public.end_listen('94200000-0000-0000-0000-000000000010')::text);
select tests.setv('expired_end',tests.v('expired_summary')::jsonb->>'ended_at');
select is(tests.v('expired_end')::timestamptz,(select started_at+interval '2 hours' from public.listen_sessions where id='94200000-0000-0000-0000-000000000010'),'expired session ends at its two hour deadline');
select is(public.end_listen('94200000-0000-0000-0000-000000000010')::text,tests.v('expired_summary'),'repeat end returns cached summary');
select is((select ended_at from public.listen_sessions where id='94200000-0000-0000-0000-000000000010'),tests.v('expired_end')::timestamptz,'repeat end leaves the stored end time unchanged');

select tests.as_admin();
insert into public.listen_sessions(id,couple_id,started_by,started_at)
values('94200000-0000-0000-0000-000000000012',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042',now()-interval '3 hours');
select tests.as_user('00000000-0000-0000-0000-000000000042');
select is(public.save_listen_to_soundtrack('94200000-0000-0000-0000-000000000012'),0,'expired session is eligible to save');
select is((select ended_at from public.listen_sessions where id='94200000-0000-0000-0000-000000000012'),(select started_at+interval '2 hours' from public.listen_sessions where id='94200000-0000-0000-0000-000000000012'),'saving an expired session uses the canonical end time');

select tests.as_admin();
insert into public.listen_sessions(id,couple_id,started_by,started_at)
values('94200000-0000-0000-0000-000000000011',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042',now()-interval '1 hour');
insert into private.listen_write_attempts(user_id,kind,created_at)
select '00000000-0000-0000-0000-000000000042','end_listen',now() from generate_series(1,97);
select tests.as_user('00000000-0000-0000-0000-000000000042');
select tests.setv('end_result',public.end_listen('94200000-0000-0000-0000-000000000011')::text);
select is((tests.v('end_result')::jsonb->>'ended_at')::timestamptz,(select ended_at from public.listen_sessions where id='94200000-0000-0000-0000-000000000011'),'end returns the stored end time');
select is(public.end_listen('94200000-0000-0000-0000-000000000011')::text,tests.v('end_result'),'repeat end returns the same summary');
select tests.as_admin();
select is((select count(*)::int from private.listen_write_attempts where user_id='00000000-0000-0000-0000-000000000042' and kind='end_listen'),100,'idempotent end does not consume a write slot');

insert into public.listen_queue(id,couple_id,added_by,video_id,title,position) values
('94200000-0000-0000-0000-000000000020',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042','bcdefghijkl','Remove A',1),
('94200000-0000-0000-0000-000000000021',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042','cdefghijklm','Remove B',2);
insert into private.listen_write_attempts(user_id,kind,created_at)
select '00000000-0000-0000-0000-000000000042','queue_remove',now() from generate_series(1,199);
select tests.as_user('00000000-0000-0000-0000-000000000042');
select lives_ok($$select public.queue_remove('94200000-0000-0000-0000-000000000020')$$,'queue remove succeeds at its daily cap');
select throws_ok($$select public.queue_remove('94200000-0000-0000-0000-000000000021')$$,'P0001','RATE_LIMITED','queue remove rejects the next write');
select tests.as_admin();
select is((select count(*)::int from private.listen_write_attempts where user_id='00000000-0000-0000-0000-000000000042' and kind='queue_remove'),200,'rejected remove leaves no attempt row');

insert into public.listen_queue(id,couple_id,added_by,video_id,title,position) values
('94200000-0000-0000-0000-000000000030',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042','defghijklmn','Move A',1),
('94200000-0000-0000-0000-000000000031',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042','efghijklmno','Move B',2);
insert into private.listen_write_attempts(user_id,kind,created_at)
select '00000000-0000-0000-0000-000000000042','queue_move',now() from generate_series(1,299);
select tests.as_user('00000000-0000-0000-0000-000000000042');
select lives_ok($$select public.queue_move('94200000-0000-0000-0000-000000000030',2)$$,'queue move succeeds at its daily cap');
select throws_ok($$select public.queue_move('94200000-0000-0000-0000-000000000031',1)$$,'P0001','RATE_LIMITED','queue move rejects the next write');
select tests.as_admin();
select is((select count(*)::int from private.listen_write_attempts where user_id='00000000-0000-0000-0000-000000000042' and kind='queue_move'),300,'rejected move leaves no attempt row');

insert into private.listen_write_attempts(user_id,kind,created_at)
select '00000000-0000-0000-0000-000000000042','listen_pass_pick',now() from generate_series(1,99);
select tests.as_user('00000000-0000-0000-0000-000000000042');
select lives_ok($$select public.listen_pass_pick()$$,'pass pick succeeds at its daily cap');
select throws_ok($$select public.listen_pass_pick()$$,'P0001','RATE_LIMITED','pass pick rejects the next write');
select tests.as_admin();
select is((select count(*)::int from private.listen_write_attempts where user_id='00000000-0000-0000-0000-000000000042' and kind='listen_pass_pick'),100,'rejected pass leaves no attempt row');

insert into public.listen_queue(id,couple_id,added_by,video_id,title,position) values
('94200000-0000-0000-0000-000000000040',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042','fghijklmnop','Mark A',1),
('94200000-0000-0000-0000-000000000041',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042','ghijklmnopq','Mark B',2);
insert into private.listen_write_attempts(user_id,kind,created_at)
select '00000000-0000-0000-0000-000000000042','listen_mark',now() from generate_series(1,498);
select tests.as_user('00000000-0000-0000-0000-000000000042');
select tests.setv('mark_session',public.start_listen(false)->>'session_id');
select lives_ok($$select public.listen_mark(tests.v('mark_session')::uuid,'94200000-0000-0000-0000-000000000040','played')$$,'listen mark succeeds at its daily cap');
select throws_ok($$select public.listen_mark(tests.v('mark_session')::uuid,'94200000-0000-0000-0000-000000000041','played')$$,'P0001','RATE_LIMITED','listen mark rejects the next write');
select tests.as_admin();
select is((select count(*)::int from private.listen_write_attempts where user_id='00000000-0000-0000-0000-000000000042' and kind='listen_mark'),500,'rejected mark leaves no attempt row');
select is((select count(*)::int from public.listen_queue where id='94200000-0000-0000-0000-000000000041'),1,'rejected mark leaves its song queued');
delete from public.listen_sessions where id=tests.v('mark_session')::uuid;

insert into public.listen_sessions(id,couple_id,started_by,started_at,ended_at) values
('94200000-0000-0000-0000-000000000050',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042',now()-interval '1 hour',now()),
('94200000-0000-0000-0000-000000000051',tests.v('couple')::uuid,'00000000-0000-0000-0000-000000000042',now()-interval '1 hour',now());
insert into private.listen_write_attempts(user_id,kind,created_at)
select '00000000-0000-0000-0000-000000000042','save_listen_to_soundtrack',now() from generate_series(1,48);
select tests.as_user('00000000-0000-0000-0000-000000000042');
select is(public.save_listen_to_soundtrack('94200000-0000-0000-0000-000000000050'),0,'save succeeds at its daily cap');
select throws_ok($$select public.save_listen_to_soundtrack('94200000-0000-0000-0000-000000000051')$$,'P0001','RATE_LIMITED','save rejects the next write');
select tests.as_admin();
select ok((select saved_at is null from public.listen_sessions where id='94200000-0000-0000-0000-000000000051'),'rejected save leaves session unsaved');

insert into private.listen_write_attempts(user_id,kind,created_at)
select '00000000-0000-0000-0000-000000000042','listen_date',now() from generate_series(1,29);
select tests.as_user('00000000-0000-0000-0000-000000000042');
select lives_ok($$select public.set_listen_date(1,'20:00')$$,'date set succeeds at the combined daily cap');
select throws_ok($$select public.clear_listen_date()$$,'P0001','RATE_LIMITED','date clear shares the cap with date set');
select tests.as_admin();
select is((select count(*)::int from private.listen_write_attempts where user_id='00000000-0000-0000-0000-000000000042' and kind='listen_date'),30,'rejected clear leaves no attempt row');
select ok(exists(select 1 from public.listen_dates where couple_id=tests.v('couple')::uuid),'rejected clear leaves the date intact');

delete from public.listen_queue where couple_id=tests.v('couple')::uuid;
update public.listen_rooms set next_pick='00000000-0000-0000-0000-000000000042' where couple_id=tests.v('couple')::uuid;
insert into private.listen_queue_adds(user_id,client_id,created_at)
select '00000000-0000-0000-0000-000000000042',null,now() from generate_series(1,98);
select tests.as_user('00000000-0000-0000-0000-000000000042');
select is(public.queue_add('94200000-0000-0000-0000-000000000060','ijklmnopqrs','Cap song A',null,null)::text,'94200000-0000-0000-0000-000000000060','queue add succeeds at daily cap 100');
select tests.as_admin();
update public.listen_rooms set next_pick='00000000-0000-0000-0000-000000000042' where couple_id=tests.v('couple')::uuid;
select tests.as_user('00000000-0000-0000-0000-000000000042');
select throws_ok($$select public.queue_add('94200000-0000-0000-0000-000000000061','jklmnopqrst','Cap song B',null,null)$$,'P0001','RATE_LIMITED','queue add rejects the 101st daily write');
select is(public.queue_add('94200000-0000-0000-0000-000000000001','abcdefghijk','Retry song',null,null)::text,'94200000-0000-0000-0000-000000000001','client retry bypasses a full add cap');
select tests.as_admin();
select is((select count(*)::int from private.listen_queue_adds where user_id='00000000-0000-0000-0000-000000000042' and (created_at at time zone 'UTC')::date=(now() at time zone 'UTC')::date),100,'rejected queue add leaves no ledger row');
select is((select count(*)::int from public.listen_queue where id in ('94200000-0000-0000-0000-000000000060','94200000-0000-0000-0000-000000000061')),1,'rejected queue add does not add a song');

insert into private.listen_jam_attempts(user_id,created_at)
select '00000000-0000-0000-0000-000000000042',now() from generate_series(1,9);
select tests.as_user('00000000-0000-0000-0000-000000000042');
select lives_ok($$select public.listen_jam('https://open.spotify.com/jam/abc123')$$,'Jam succeeds at 10 attempts per 24 hours');
select throws_ok($$select public.listen_jam('https://open.spotify.com/jam/def456')$$,'P0001','RATE_LIMITED','Jam rejects the 11th attempt in 24 hours');
select tests.as_admin();
select is((select count(*)::int from private.listen_jam_attempts where user_id='00000000-0000-0000-0000-000000000042' and created_at>now()-interval '24 hours'),10,'rejected Jam leaves no attempt row');

update public.listen_dates set active=true,free=false,last_reminded_at=null,next_at=date_trunc('minute',now())+interval '7 minutes' where couple_id=tests.v('couple')::uuid;
select tests.setv('reminder_due',(select next_at::text from public.listen_dates where couple_id=tests.v('couple')::uuid));
select lives_ok($$select private.enqueue_listen_dates()$$,'upcoming reminder cron runs');
select ok(exists(select 1 from public.notification_outbox where kind='listen_date' and collapse_key='listen_date:'||tests.v('couple')
  and body='At '||lower(to_char(tests.v('reminder_due')::timestamptz at time zone 'UTC','FMHH12:MI am'))||'. Start your call, then open the room.'),'reminder gives the time without a fixed countdown');
select ok(not exists(select 1 from public.notification_outbox where kind='listen_date' and collapse_key='listen_date:'||tests.v('couple') and body like 'In 10 minutes%'),'reminder copy has no stale ten minute claim');
select tests.setv('reminder_count',(select count(*)::text from public.notification_outbox where kind='listen_date'));
update public.listen_dates set active=true,free=true,last_reminded_at=now()-interval '6 minutes',next_at=now()-interval '1 minute' where couple_id=tests.v('couple')::uuid;
select lives_ok($$select private.enqueue_listen_dates()$$,'missed free reminder is advanced quietly');
select is((select count(*)::text from public.notification_outbox where kind='listen_date'),tests.v('reminder_count'),'missed slot sends no reminder');
select ok((select active and free and next_at>now() from public.listen_dates where couple_id=tests.v('couple')::uuid),'missed slot advances without consuming the free date');

select * from finish();
rollback;
