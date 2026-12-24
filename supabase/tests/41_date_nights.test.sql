-- Phase 3b: date nights and bucket list (migration 20261224000049_date_nights.sql).
-- Runs in one transaction, so now() is constant.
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
create function tests.id(p_n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0041-'||lpad(p_n::text,12,'0'))::uuid
$$;
create function tests.as_user(p int) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims',json_build_object('sub',tests.id(p),'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',tests.id(p)::text,true);
  execute 'set local role authenticated';
end $$;
create function tests.as_admin() returns void language plpgsql as $$ begin
  execute 'reset role';
  perform set_config('request.jwt.claims','',true);
  perform set_config('request.jwt.claim.sub','',true);
end $$;
create function tests.mkuser(p int,p_name text) returns void language plpgsql as $$ begin
  insert into auth.users(id,email) values(tests.id(p),p_name||'@dates.test');
  update public.profiles set display_name=p_name,timezone='UTC',sleep_start='00:00',sleep_end='00:00' where id=tests.id(p);
end $$;
create function tests.pro(p int,p_on boolean) returns void language sql as $$
  select public.svc_apply_entitlement(tests.id(p),p_on,now()+case when p_on then interval '30 days' else -interval '1 day' end,
    'couple_pro_monthly','app_store','normal',false)
$$;
create function tests.couple() returns uuid language sql as $$ select tests.v('couple')::uuid $$;
create function tests.kit(n int) returns uuid language sql immutable as $$
  select ('0da7e000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function tests.ses(n int) returns public.date_sessions language sql as $$
  select * from public.date_sessions where id=tests.id(n)
$$;
create function tests.outbox(p int,p_kind text) returns int language sql as $$
  select count(*)::int from public.notification_outbox where recipient_id=tests.id(p) and kind=p_kind
$$;
create function tests.casts() returns int language sql as $$
  select count(*)::int from realtime.messages where topic='couple:'||tests.v('couple') and event='dates_updated'
$$;
create function tests.wipe() returns void language sql as $$
  delete from public.date_sessions where couple_id=tests.couple();
  delete from public.notification_outbox where kind like 'date\_%';
$$;
create function tests.path(p int,p_file text) returns text language sql as $$
  select tests.v('couple')||'/'||tests.id(p)::text||'/'||p_file
$$;
create function tests.upload(p int,p_file text) returns void language sql as $$
  insert into storage.objects(bucket_id,name) values('memories',tests.path(p,p_file))
$$;
grant execute on all functions in schema tests to public;

select no_plan();

select tests.mkuser(n,'date'||n) from generate_series(1,5) n;
select tests.as_user(1);
select tests.setv('invite',(select invite_code from public.create_invite()));
select tests.as_user(2);
select tests.setv('couple',public.join_couple_by_code(tests.v('invite'))::text);
select tests.as_user(3);
select tests.setv('invite2',(select invite_code from public.create_invite()));
select tests.as_user(4);
select tests.setv('couple2',public.join_couple_by_code(tests.v('invite2'))::text);
select tests.as_admin();

-- ---------------------------------------------------------------- seed
select is((select count(*)::int from public.date_kits where couple_id is null),12,'12 launch dates');
select is((select count(*)::int from public.date_kits where is_free),3,'three are free');
select ok((select bool_and(private.date_steps_ok(steps,false) and private.date_prep_ok(prep)) from public.date_kits),'seed steps and prep are valid');
select ok(not exists(select 1 from public.date_kits where steps::text||prep::text||title||summary ~ '[''—]'),'curly apostrophes, no em dashes');

-- ---------------------------------------------------------------- access
select ok(not has_table_privilege(r,'public.'||t,p), r||' cannot '||p||' '||t)
  from unnest(array['anon','authenticated']) r,
       unnest(array['date_kits','date_kit_likes','date_kit_matches','date_prep','date_sessions']) t,
       unnest(array['select','insert','update','delete']) p;
create table tests.rpc (q text);
grant select on tests.rpc to public;
insert into tests.rpc
select format('select public.%s', q) from unnest(array[
 'get_date_nights()','get_date_kit(tests.kit(1))','date_prep_set(tests.kit(1),0,true)','date_kit_like(tests.kit(1),true)',
 'date_pick_for_us()','date_plan(tests.id(900),tests.kit(1),now()+interval ''1 day'')','date_plan_cancel(tests.id(900))',
 'date_start(tests.id(900),tests.kit(1),false)','get_date_session(tests.id(900))','date_ready(tests.id(900))',
 'date_begin(tests.id(900))','date_step(tests.id(900),1,2)','date_timer(tests.id(900),1,''start'')','date_finish(tests.id(900))',
 'date_save(tests.id(900),tests.id(901),null,null)','get_past_dates()','date_kit_save(tests.id(902),''x'',''[]'')',
 'date_kit_delete(tests.id(902))','get_bucket()','bucket_add(tests.id(903),''x'')','bucket_done(tests.id(903),true)',
 'bucket_remove(tests.id(903))','visit_item_link(tests.id(904),null,null)','bucket_to_visit(tests.id(904),tests.id(903))']) q;
select tests.as_user(5);
select throws_ok(q,'P0001','NOT_PAIRED','unpaired: '||q) from tests.rpc;
select tests.as_admin();
set local role anon;
select throws_ok(q,'42501',null,'anon: '||q) from tests.rpc;
reset role;

-- ---------------------------------------------------------------- likes are private
select tests.as_user(1);
select is(public.date_kit_like(tests.kit(4),true),'{"matched":false,"new_match":false}'::jsonb,'anyone may like a Pro date');
select tests.as_admin();
select is(tests.casts(),0,'a lone like broadcasts nothing');
select is(tests.outbox(2,'date_match'),0,'and pushes nothing');
select tests.as_user(2);
select tests.setv('nights',public.get_date_nights()::text);
select tests.setv('kit4',public.get_date_kit(tests.kit(4))::text);
select is((select count(*)::int from jsonb_array_elements(tests.v('nights')::jsonb->'kits') k
            where k->>'liked' is not null or (k->>'matched')::boolean),0,'partner sees no like and no match');
select is((tests.v('nights')::jsonb->>'swipe_left')::int,12,'partner count unaffected');
select is(tests.v('kit4')::jsonb->>'liked',null,'kit detail hides it');
select is((select array_agg(k->>'slug' order by n) from jsonb_array_elements(tests.v('nights')::jsonb->'kits') with ordinality x(k,n))[1],
  'walk-my-city','order does not move');
select is(public.date_kit_like(tests.kit(4),false),'{"matched":false,"new_match":false}'::jsonb,'a no tells nothing');
select is(public.date_kit_like(tests.kit(4),true),'{"matched":true,"new_match":true}'::jsonb,'both like: match');
select is(public.date_kit_like(tests.kit(4),true),'{"matched":true,"new_match":false}'::jsonb,'replay');
select tests.as_admin();
select is(tests.outbox(1,'date_match'),1,'match pushed to the other person');
select is(tests.outbox(2,'date_match'),0,'not to the one who swiped');
select is(tests.casts(),1,'one broadcast for the match');
select tests.as_user(2);
select is(public.date_kit_like(tests.kit(4),null),'{"matched":false,"new_match":false}'::jsonb,'take it back');
select ok(not (public.get_date_kit(tests.kit(4))->>'matched')::boolean,'match removed');
select is(public.date_kit_like(tests.kit(4),true),'{"matched":true,"new_match":true}'::jsonb,'match again');
select tests.as_admin();
select is(tests.outbox(1,'date_match'),1,'pushed once ever per date');
select tests.as_user(3);
select ok(not (public.get_date_kit(tests.kit(4))->>'matched')::boolean,'another couple sees nothing');

-- ---------------------------------------------------------------- kit detail and prep
select tests.as_user(1);
select ok(public.get_date_kit(tests.kit(4))->'steps'='null'::jsonb
   and jsonb_array_length(public.get_date_kit(tests.kit(4))->'step_titles')=5,'free couple: titles only for a Pro date');
select is(jsonb_array_length(public.get_date_kit(tests.kit(1))->'steps'),6,'free date shows steps');
select throws_ok($$select public.date_prep_set(tests.kit(1),3,true)$$,'P0001','INVALID_ARGS','index past the list');
select throws_ok($$select public.date_prep_set(tests.kit(1),-1,true)$$,'P0001','INVALID_ARGS','index below the list');
select tests.as_admin();
select tests.setv('c0',tests.casts()::text);
select tests.as_user(1);
select public.date_prep_set(tests.kit(1),i,true) from generate_series(0,1) i;
select tests.as_admin();
select is(tests.casts(),tests.v('c0')::int,'single ticks are not announced');
select tests.as_user(2);
select ok(not (public.get_date_kit(tests.kit(1))->>'partner_ready')::boolean
  and public.get_date_kit(tests.kit(1))->'my_done'='[]'::jsonb,'partner ticks are not returned');
select tests.as_user(1);
select public.date_prep_set(tests.kit(1),2,true);
select public.date_prep_set(tests.kit(1),2,true);
select tests.as_admin();
select is(tests.casts(),tests.v('c0')::int+1,'a complete list is announced once');
select tests.as_user(2);
select ok((public.get_date_kit(tests.kit(1))->>'partner_ready')::boolean,'partner ready');

-- ---------------------------------------------------------------- free plan
select tests.as_user(1);
select ok((public.get_date_nights()->>'can_plan_free')::boolean,'free plan available');
select throws_ok($$select public.date_plan(tests.id(10),tests.kit(4),now()+interval '3 days')$$,'P0001','PRO_REQUIRED','Pro date needs Pro');
select throws_ok($$select public.date_plan(tests.id(10),tests.kit(1),now()+interval '4 minutes')$$,'P0001','INVALID_ARGS','too soon');
select throws_ok($$select public.date_plan(tests.id(10),tests.kit(1),now()+interval '91 days')$$,'P0001','INVALID_ARGS','too far');
select is(public.date_plan(tests.id(10),tests.kit(1),now()+interval '3 days')->>'free_plan','true','free plan');
select lives_ok($$select public.date_plan(tests.id(10),tests.kit(1),now()+interval '3 days')$$,'replay');
select throws_ok($$select public.date_plan(tests.id(11),tests.kit(2),now()+interval '3 days')$$,'P0001','DATE_EXISTS','one planned');
select tests.as_admin();
select is(tests.outbox(2,'date_planned'),1,'partner told once');
select is((select body from public.notification_outbox where recipient_id=tests.id(2) and kind='date_planned'),'date1 planned a date night','copy');
select tests.as_user(2);
select lives_ok($$select public.date_plan(tests.id(10),tests.kit(2),now()+interval '4 days')$$,'partner moves the free plan');
select throws_ok($$select public.date_plan(tests.id(10),tests.kit(4),now()+interval '4 days')$$,'P0001','PRO_REQUIRED','cannot switch it to a Pro date');
select is(public.get_date_nights()->'planned'->>'kit_id',tests.kit(2)::text,'planned summary');
select tests.as_user(3);
select throws_ok($$select public.date_plan(tests.id(10),tests.kit(1),now()+interval '3 days')$$,'P0001','NOT_FOUND','another couple: plan');
select throws_ok($$select public.date_plan_cancel(tests.id(10))$$,'P0001','NOT_FOUND','another couple: cancel');
select throws_ok($$select public.date_start(tests.id(10),null,false)$$,'P0001','NOT_FOUND','another couple: start');
select tests.as_user(1);
select lives_ok($$select public.date_plan_cancel(tests.id(10))$$,'cancel');
select lives_ok($$select public.date_plan_cancel(tests.id(10))$$,'cancel again');
select ok((public.get_date_nights()->>'can_plan_free')::boolean,'cancelling does not use it up');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where kind='date_planned' and body='date1 cancelled your date night'),1,'one cancel push');
select tests.as_user(1);
select lives_ok($$select public.date_plan(tests.id(11),tests.kit(1),now()+interval '30 minutes')$$,'plan again');
select tests.as_admin();
delete from public.notification_outbox where kind like 'date\_%';
select private.date_tick();
select is(tests.outbox(1,'date_reminder'),0,'planned under an hour ahead: no reminder');
select ok((tests.ses(11)).hour_reminded_at is not null,'but stamped');
select tests.as_user(1);
select lives_ok($$select public.date_plan(tests.id(11),tests.kit(1),now()+interval '5 days')$$,'the existing free plan can still move');
select lives_ok($$select public.date_plan_cancel(tests.id(11))$$,'and be cancelled');
select ok(not (public.get_date_nights()->>'can_plan_free')::boolean,'used after the reminder, even if moved');
select throws_ok($$select public.date_plan(tests.id(12),tests.kit(1),now()+interval '3 days')$$,'P0001','PRO_REQUIRED','no second free plan');

-- a start uses it too
select tests.as_admin();
select tests.wipe();
select tests.as_user(1);
select public.date_plan(tests.id(13),tests.kit(1),now()+interval '3 days');
select lives_ok($$select public.date_start(tests.id(13),null,false)$$,'start the planned date');
select ok(not (public.get_date_nights()->>'can_plan_free')::boolean,'used after a start');
select public.date_finish(tests.id(13));
select throws_ok($$select public.date_start(tests.id(14),tests.kit(4),false)$$,'P0001','PRO_REQUIRED','starting a Pro date needs Pro');

-- the 10 a day cap
select tests.as_admin();
select tests.wipe();
select tests.pro(1,true);
select tests.as_user(1);
select public.date_plan(tests.id(15),tests.kit(4),now()+interval '2 days'+make_interval(mins=>i)) from generate_series(1,13) i;
select tests.as_admin();
select is(tests.outbox(2,'date_planned'),10,'ten plan pushes a day');

-- lapsed Pro: cannot move, can cancel
select tests.pro(1,false);
insert into public.date_sessions(id,couple_id,title,minutes,free_plan,free_used,cancelled_at)
values(tests.id(99),tests.couple(),'spent',30,true,true,now());
select tests.as_user(2);
select throws_ok($$select public.date_plan(tests.id(15),tests.kit(4),now()+interval '6 days')$$,'P0001','PRO_REQUIRED','lapsed: cannot move a Pro plan');
select throws_ok($$select public.date_start(tests.id(15),null,false)$$,'P0001','PRO_REQUIRED','lapsed: cannot start it');
select lives_ok($$select public.date_plan_cancel(tests.id(15))$$,'lapsed: can cancel');

-- ---------------------------------------------------------------- start, ready, steps, timer
select tests.as_admin();
select tests.wipe();
select tests.pro(1,true);
select tests.as_user(1);
select tests.setv('s',public.date_start(tests.id(20),tests.kit(4),true)::text);
select ok(tests.v('s')::jsonb->>'step'='0' and tests.v('s')::jsonb->>'joined'='false'
  and tests.v('s')::jsonb->>'step_count'='5','ready check');
select is(public.date_start(tests.id(20),tests.kit(4),true)->>'joined','false','replay by the starter');
select tests.as_user(2);
select tests.setv('s2',public.date_start(tests.id(21),tests.kit(1),false)::text);
select ok(tests.v('s2')::jsonb->>'id'=tests.id(20)::text and tests.v('s2')::jsonb->>'joined'='true','second start joins the live one');
select is(public.get_date_nights()->'live'->>'id',tests.id(20)::text,'live in the library');
select is(public.date_ready(tests.id(20))->>'step','0','one ready: still waiting');
select tests.as_user(1);
select ok(public.get_date_session(tests.id(20))->>'partner_ready'='true'
  and public.get_date_session(tests.id(20))->>'me_ready'='false','ready flags');
select is(public.date_ready(tests.id(20))->>'step','1','both ready: begins');
select is(public.date_step(tests.id(20),1,2)->>'step','2','next');
select tests.as_user(2);
select is(public.date_step(tests.id(20),1,2)->>'step','2','second tap at once moves nothing');
select is(public.date_step(tests.id(20),2,1)->>'step','1','back');
select throws_ok($$select public.date_step(tests.id(20),1,3)$$,'P0001','INVALID_ARGS','one step at a time');
select throws_ok($$select public.date_step(tests.id(20),1,0)$$,'P0001','INVALID_ARGS','not back to the ready check');
select throws_ok($$select public.date_timer(tests.id(20),1,'start')$$,'P0001','INVALID_ARGS','not a timer step');
select public.date_step(tests.id(20),1,2);
select is((public.date_timer(tests.id(20),2,'start')->>'timer_ends_at')::timestamptz,now()+interval '60 seconds','server clock');
select is((public.date_timer(tests.id(20),2,'start')->>'timer_ends_at')::timestamptz,now()+interval '60 seconds','start twice');
select is(public.date_timer(tests.id(20),2,'pause')->>'timer_left_s','60','paused');
select is((public.date_timer(tests.id(20),2,'start')->>'timer_ends_at')::timestamptz,now()+interval '60 seconds','resumed');
select is(public.date_timer(tests.id(20),2,'reset')->>'timer_ends_at',null,'reset');
select public.date_timer(tests.id(20),2,'start');
select is(public.date_timer(tests.id(20),1,'reset')->>'timer_ends_at' is null,false,'a stale step changes nothing');
select ok(public.date_step(tests.id(20),2,3)->>'timer_ends_at' is null,'a step clears the timer');
select tests.as_admin();
select ok((tests.ses(20)).timer_ends_at is null,'cleared on the server');
-- copied steps
update public.date_kits set steps='[{"title":"changed","body":"","kind":"do"}]' where id=tests.kit(4);
select tests.as_user(1);
select is(jsonb_array_length(public.get_date_session(tests.id(20))->'steps'),5,'a running date keeps its copy');
select public.date_prep_set(tests.kit(4),0,true);
select public.date_step(tests.id(20),3,4);
select public.date_step(tests.id(20),4,5);
select ok(public.date_step(tests.id(20),5,6)->>'finished_at' is not null,'leaving the last step finishes');
select lives_ok($$select public.date_finish(tests.id(20))$$,'finish again');
select is(public.date_step(tests.id(20),5,4)->>'step','5','nothing moves after the end');
select is(public.get_date_kit(tests.kit(4))->'my_done','[]'::jsonb,'prep cleared');
select tests.as_user(3);
select throws_ok($$select public.get_date_session(tests.id(20))$$,'P0001','NOT_FOUND','another couple: session');
select throws_ok($$select public.date_step(tests.id(20),1,2)$$,'P0001','NOT_FOUND','another couple: step');

-- begin without the other, 2 h window
select tests.as_admin();
select tests.wipe();
select tests.as_user(1);
select public.date_start(tests.id(22),tests.kit(1),true);
select is(public.date_begin(tests.id(22))->>'step','1','carry on alone');
select tests.as_admin();
update public.date_sessions set started_at=now()-interval '2 hours' where id=tests.id(22);
select tests.as_user(1);
select ok(public.get_date_nights()->'live'='null'::jsonb,'not live after 2 hours');
select ok(public.get_date_session(tests.id(22))->>'finished_at' is not null,'computed as finished');
select is(public.date_step(tests.id(22),1,2)->>'step','1','cannot move an expired date');
select is(public.date_start(tests.id(23),tests.kit(1),false)->>'id',tests.id(23)::text,'a new one can start');
select tests.as_admin();
select ok((tests.ses(22)).finished_at=now(),'stamped');
update public.date_sessions set started_at=now()-interval '3 hours' where id=tests.id(23);
select private.date_tick();
select ok((tests.ses(23)).finished_at is not null,'cron stamps it');

-- stale plan
select tests.wipe();
select tests.as_user(1);
select public.date_plan(tests.id(24),tests.kit(1),now()+interval '1 day');
select tests.as_admin();
update public.date_sessions set planned_at=now()-interval '3 hours' where id=tests.id(24);
delete from public.notification_outbox where kind like 'date\_%';
select tests.as_user(1);
select ok(public.get_date_nights()->'planned'='null'::jsonb,'a long past plan is gone');
select tests.as_admin();
select private.date_tick();
select ok((tests.ses(24)).cancelled_at is not null,'cron cancels it');
select is((select count(*)::int from public.notification_outbox where kind like 'date\_%'),0,'without a message');

-- ---------------------------------------------------------------- start push
select tests.wipe();
delete from public.notification_outbox where recipient_id=tests.id(2);
select tests.as_user(1);
select public.date_start(tests.id(25),tests.kit(1),false);
select tests.as_admin();
select ok((select not silent and collapse_key='date:'||tests.v('couple') from public.notification_outbox
  where recipient_id=tests.id(2) and kind='date_started'),'awake: a normal push');
select tests.wipe();
delete from public.notification_outbox where recipient_id=tests.id(2);
update public.profiles set sleep_start=((now() at time zone 'UTC')-interval '1 hour')::time,
  sleep_end=((now() at time zone 'UTC')+interval '1 hour')::time where id=tests.id(2);
select tests.as_user(1);
select public.date_start(tests.id(26),tests.kit(1),false);
select tests.as_admin();
select ok((select silent from public.notification_outbox where recipient_id=tests.id(2) and kind='date_started'),'asleep: silent');
select is(tests.outbox(2,'digest'),0,'and no digest');
update public.profiles set sleep_start='00:00',sleep_end='00:00' where id=tests.id(2);

-- ---------------------------------------------------------------- reminders
select tests.wipe();
update public.profiles set timezone='Asia/Singapore' where id=tests.id(1);
update public.profiles set timezone='America/New_York' where id=tests.id(2);
select tests.as_user(1);
select public.date_plan(tests.id(27),tests.kit(1),now()+interval '3 days');
select tests.as_admin();
delete from public.notification_outbox where kind like 'date\_%';
update public.date_sessions set planned_at=now()+interval '23 hours', set_at=now()-interval '2 days' where id=tests.id(27);
select private.date_tick();
select private.date_tick();
select is(tests.outbox(1,'date_reminder')+tests.outbox(2,'date_reminder'),2,'day before: once each');
select is((select title from public.notification_outbox where recipient_id=tests.id(1) and kind='date_reminder'),
  'Tomorrow: Walk me through your city','day copy');
delete from public.notification_outbox where kind like 'date\_%';
update public.date_sessions set planned_at=now()+interval '50 minutes' where id=tests.id(27);
select private.date_tick();
select private.date_tick();
select is(tests.outbox(1,'date_reminder')+tests.outbox(2,'date_reminder'),2,'an hour before: once each');
select is((select body from public.notification_outbox where recipient_id=tests.id(p) and kind='date_reminder'),
  lower(to_char((now()+interval '50 minutes') at time zone z,'FMHH12:MI am'))||' your time. Time to get ready.','own zone: '||z)
  from (values (1,'Asia/Singapore'),(2,'America/New_York')) v(p,z);
-- planned less than 24 h ahead: no day-before
select tests.wipe();
select tests.as_user(1);
select public.date_plan(tests.id(28),tests.kit(1),now()+interval '20 hours');
select tests.as_admin();
delete from public.notification_outbox where kind like 'date\_%';
select private.date_tick();
select is(tests.outbox(1,'date_reminder'),0,'no day-before for a near plan');
update public.profiles set timezone='UTC' where id in (tests.id(1),tests.id(2));

-- ---------------------------------------------------------------- save (free couple) and storage
select tests.wipe();
select tests.pro(1,false);
delete from public.memories where couple_id=tests.couple();
select tests.as_user(1);
select throws_ok($$select tests.upload(1,'early.jpg')$$,'42501',null,'free: no upload without a date');
select public.date_start(tests.id(30),tests.kit(1),false);
select public.date_finish(tests.id(30));
select throws_ok($$select tests.upload(2,'p.jpg')$$,'42501',null,'not into the partner folder');
select throws_ok($$select tests.upload(1,'sub/p.jpg')$$,'42501',null,'not into a subfolder');
select throws_ok($$select tests.upload(1,'p.exe')$$,'42501',null,'photos only');
select lives_ok($$select tests.upload(1,'p.jpg')$$,'free: the date photo');
select throws_ok($$select public.date_save(tests.id(30),tests.id(31),null,tests.path(2,'p.jpg'))$$,'P0001','INVALID_ARGS','own folder only');
select throws_ok($$select public.date_save(tests.id(30),tests.id(31),null,tests.path(1,'gone.jpg'))$$,'P0001','PHOTO_NOT_FOUND','must be uploaded');
select lives_ok($$select public.date_save(tests.id(30),tests.id(31),'  Lovely  ',tests.path(1,'p.jpg'))$$,'free save');
select throws_ok($$select tests.upload(1,'q.jpg')$$,'42501',null,'no more uploads once saved');
select tests.as_user(2);
select is(public.date_save(tests.id(30),tests.id(32),'other',null)->>'memory_id',tests.id(31)::text,'second save returns the first');
select ok((public.get_date_session(tests.id(30))->>'saved')::boolean,'saved flag');
select tests.as_admin();
select is((select kind::text||'/'||caption from public.memories where id=tests.id(31)),'photo/Lovely','photo memory');
select is((select count(*)::int from public.memories where couple_id=tests.couple()),1,'one memory');
select is(tests.outbox(2,'memory_added'),1,'the usual memory push');
select tests.wipe();
select tests.as_user(1);
select public.date_start(tests.id(33),tests.kit(1),false);
select public.date_finish(tests.id(33));
select lives_ok($$select tests.upload(1,'r1.jpg')$$,'room for a retry');
select lives_ok($$select tests.upload(1,'r2.jpg')$$,'and another');
select throws_ok($$select tests.upload(1,'r3.jpg')$$,'42501',null,'no more than three files since this date began');
select tests.as_user(3);
select throws_ok($$select public.date_save(tests.id(33),tests.id(34),null,null)$$,'P0001','NOT_FOUND','another couple cannot save');
select tests.as_user(1);
select public.date_start(tests.id(35),tests.kit(1),false);
select public.date_finish(tests.id(35));
select public.date_save(tests.id(35),tests.id(36),null,null);
select tests.as_admin();
select is((select kind::text||'/'||caption||'/'||(storage_path is null) from public.memories where id=tests.id(36)),
  'milestone/Walk me through your city/true','milestone without a photo');
select tests.as_user(1);
select public.date_start(tests.id(37),tests.kit(1),false);
select public.date_finish(tests.id(37));
select throws_ok($$select public.date_save(tests.id(37),tests.id(36),null,null)$$,'P0001','INVALID_ARGS','memory id reuse');
select tests.as_admin();
update public.date_sessions set finished_at=now()-interval '25 hours' where id=tests.id(37);
select tests.as_user(1);
select throws_ok($$select public.date_save(tests.id(37),tests.id(38),null,null)$$,'P0001','NOT_FOUND','too late after a day');
select throws_ok($$select tests.upload(1,'late.jpg')$$,'42501',null,'no upload after a day');
select ok(public.get_past_dates()->'dates'='[]'::jsonb and (public.get_past_dates()->>'count')::int=3,'free: count only');
select tests.as_admin();
select tests.pro(1,true);
select tests.as_user(1);
select is(jsonb_array_length(public.get_past_dates()->'dates'),3,'Pro: past dates');

-- ---------------------------------------------------------------- own dates
select throws_ok(format('select public.date_kit_save(tests.id(40),%L,%L)',t,s),'P0001','INVALID_ARGS','bad input: '||w)
from (values ('','[{"title":"a","kind":"do"}]','empty title'),
  ('x','[]','no steps'),('x','{}','not a list'),('x','[1]','not an object'),
  ('x','[{"title":"a","kind":"feature","feature":"draw"}]','feature step'),
  ('x','[{"title":"a","kind":"timer"}]','timer without time'),
  ('x','[{"title":"a","kind":"timer","seconds":"60"}]','seconds as text'),
  ('x','[{"title":"a","kind":"timer","seconds":9}]','too short'),
  ('x','[{"title":"a","kind":"timer","seconds":10.5}]','fraction'),
  ('x','[{"title":"a","kind":"do","seconds":60}]','seconds on do'),
  ('x','[{"title":"a","kind":"do","first":"me"}]','bad first'),
  ('x','[{"title":"  ","kind":"do"}]','blank step'),
  ('x','[{"title":"a","kind":"do","extra":1}]','unknown key'),
  ('x','[{"title":5,"kind":"do"}]','title not text')) v(t,s,w);
select lives_ok($$select public.date_kit_save(tests.id(40),'Ours','[{"title":"Cook","kind":"timer","seconds":2000},{"title":"Talk","kind":"question","first":"one"}]')$$,'create');
select lives_ok($$select public.date_kit_save(tests.id(40),'Ours','[{"title":"Cook","kind":"timer","seconds":2000},{"title":"Talk","kind":"question","first":"one"}]')$$,'replay');
select is(public.get_date_kit(tests.id(40))->>'minutes','35','minutes from the timers');
select is(public.get_date_kit(tests.id(40))->>'custom','true','custom');
select tests.as_user(2);
select lives_ok($$select public.date_kit_save(tests.id(40),'Ours 2','[{"title":"Talk","kind":"do"}]')$$,'either person edits');
select is(public.get_date_kit(tests.id(40))->>'minutes','30','at least 30');
select tests.as_user(3);
select throws_ok($$select public.get_date_kit(tests.id(40))$$,'P0001','NOT_FOUND','another couple cannot read');
select throws_ok($$select public.date_kit_like(tests.id(40),true)$$,'P0001','NOT_FOUND','or like');
select throws_ok($$select public.date_kit_save(tests.id(40),'x','[{"title":"a","kind":"do"}]')$$,'P0001','NOT_FOUND','or edit');
select throws_ok($$select public.date_kit_delete(tests.id(40))$$,'P0001','NOT_FOUND','or delete');
select throws_ok($$select public.date_kit_save(tests.id(41),'x','[{"title":"a","kind":"do"}]')$$,'P0001','PRO_REQUIRED','Pro only');
select tests.as_user(1);
select throws_ok($$select public.date_kit_delete(tests.kit(1))$$,'P0001','NOT_FOUND','seeded dates cannot be deleted');
select tests.as_admin();
select tests.wipe();
select tests.as_user(1);
select public.date_start(tests.id(42),tests.id(40),false);
select throws_ok($$select public.date_kit_delete(tests.id(40))$$,'P0001','DATE_LIVE','not while running');
select public.date_finish(tests.id(42));
select public.date_plan(tests.id(43),tests.id(40),now()+interval '2 days');
select tests.as_admin();
select tests.pro(1,false);
select tests.as_user(1);
select lives_ok($$select public.date_kit_delete(tests.id(40))$$,'lapsed: can delete');
select lives_ok($$select public.date_kit_delete(tests.id(40))$$,'delete again');
select is(public.get_date_session(tests.id(42))->>'title','Ours 2','past date kept');
select tests.as_admin();
select ok((tests.ses(43)).cancelled_at is not null and (tests.ses(42)).kit_id is null,'its plan is cancelled');
select tests.pro(1,true);
insert into public.date_kits(id,couple_id,title,minutes,steps)
  select tests.id(1000+n),tests.couple(),'k',30,'[{"title":"a","body":"","kind":"do"}]' from generate_series(1,50) n;
select tests.as_user(1);
select throws_ok($$select public.date_kit_save(tests.id(44),'x','[{"title":"a","kind":"do"}]')$$,'P0001','LIMIT_REACHED','50 own dates');
select tests.as_admin();
delete from public.date_kits where couple_id=tests.couple();

-- ---------------------------------------------------------------- pick for us
delete from public.date_kit_matches where couple_id=tests.couple();
select tests.wipe();
select tests.pro(1,false);
select tests.as_user(1);
select ok((public.date_pick_for_us()->>'kit_id')::uuid in (tests.kit(1),tests.kit(2),tests.kit(3)),'free: a playable date');
select public.date_kit_like(tests.kit(2),true);
select tests.as_user(2);
select public.date_kit_like(tests.kit(2),true);
select is(public.date_pick_for_us(),jsonb_build_object('kit_id',tests.kit(2),'matched',true),'a playable match first');

-- ---------------------------------------------------------------- bucket list
select throws_ok($$select public.bucket_add(tests.id(50),'Aurora')$$,'P0001','PRO_REQUIRED','adding is Pro');
select tests.as_admin();
select tests.pro(1,true);
select tests.as_user(1);
select lives_ok($$select public.bucket_add(tests.id(50),'  Aurora ')$$,'add');
select lives_ok($$select public.bucket_add(tests.id(50),'Aurora')$$,'replay');
select throws_ok($$select public.bucket_add(tests.id(51),'  ')$$,'P0001','INVALID_ARGS','empty');
select throws_ok($$select public.bucket_add(tests.id(51),repeat('x',121))$$,'P0001','INVALID_ARGS','too long');
select is(jsonb_array_length(public.get_bucket()->'wishes'),1,'one wish');
select throws_ok($$insert into public.vault_items(couple_id,created_by,kind,title) values(tests.couple(),tests.id(1),'bucket','x')$$,'42501',null,'no client insert');
update public.vault_items set title='hax' where id=tests.id(50);
delete from public.vault_items where id=tests.id(50);
select tests.as_admin();
select is((select title from public.vault_items where id=tests.id(50)),'Aurora','no client update or delete');
select tests.as_user(3);
select throws_ok($$select public.bucket_add(tests.id(50),'x')$$,'P0001','NOT_FOUND','another couple: replay');
select throws_ok($$select public.bucket_done(tests.id(50),true)$$,'P0001','NOT_FOUND','another couple: done');
select throws_ok($$select public.bucket_remove(tests.id(50))$$,'P0001','NOT_FOUND','another couple: remove');

-- ideas linked both ways
select tests.as_user(1);
select throws_ok($$select public.bucket_to_visit(tests.id(60),tests.id(50))$$,'P0001','NO_VISIT','needs a visit');
select public.upsert_visit(tests.id(61),now()+interval '10 days',null,'me',null,null,null,null,null);
select is(public.bucket_to_visit(tests.id(60),tests.id(50))->>'wish_title','Aurora','wish to visit');
select is(public.bucket_to_visit(tests.id(62),tests.id(50))->>'id',tests.id(60)::text,'returns the linked idea');
select is(public.get_bucket()->'wishes'->0->>'on_visit','true','on visit');
select is(public.get_visit()->'items'->0->>'wish_id',tests.id(50)::text,'visit shows the wish');
select public.visit_item_toggle(tests.id(60),true);
select is(public.get_bucket()->'wishes'->0->>'done','true','ticking the idea ticks the wish');
select public.visit_item_toggle(tests.id(60),false);
select is(public.get_bucket()->'wishes'->0->>'done','false','unticking undoes its own tick');
select public.bucket_done(tests.id(50),true);
select public.visit_item_toggle(tests.id(60),true);
select public.visit_item_toggle(tests.id(60),false);
select is(public.get_bucket()->'wishes'->0->>'done','true','a hand tick survives');
select throws_ok($$select public.visit_item_link(tests.id(60),tests.id(50),tests.kit(5))$$,'P0001','INVALID_ARGS','date must work together');
select is(public.visit_item_link(tests.id(60),tests.id(50),tests.kit(2))->>'kit_title','Corner-shop taste test','link a date');
select tests.as_admin();
select tests.pro(1,false);
select tests.as_user(2);
select throws_ok($$select public.visit_item_link(tests.id(60),tests.id(50),tests.kit(3))$$,'P0001','PRO_REQUIRED','setting is Pro');
select lives_ok($$select public.visit_item_link(tests.id(60),tests.id(50),null)$$,'clearing is free');
select lives_ok($$select public.bucket_done(tests.id(50),false)$$,'lapsed: tick');
select lives_ok($$select public.visit_item_link(tests.id(60),null,null)$$,'clear the wish');
select lives_ok($$select public.bucket_remove(tests.id(50))$$,'lapsed: remove');
select lives_ok($$select public.bucket_remove(tests.id(50))$$,'remove again');

-- ---------------------------------------------------------------- left in the ready check
select tests.as_admin();
select tests.wipe();
select tests.pro(1,false);
delete from public.date_prep where couple_id=tests.couple();
select tests.as_user(1);
select public.date_prep_set(tests.kit(1),0,true);
select public.date_plan(tests.id(90),tests.kit(1),now()+interval '3 days');
select public.date_start(tests.id(90),null,true);
select ok((public.get_date_nights()->>'can_plan_free')::boolean,'ready check: free plan not used yet');
select throws_ok($$select public.date_save(tests.id(90),tests.id(91),null,null)$$,'P0001','NOT_FOUND','ready check: cannot save while live');
select throws_ok($$select tests.upload(1,'ready.jpg')$$,'42501',null,'ready check: no photo upload');
select lives_ok($$select public.date_plan(tests.id(92),tests.kit(2),now()+interval '4 days')$$,'ready check still open: another free plan is allowed');
select public.date_plan_cancel(tests.id(92));
select public.date_finish(tests.id(90));
select is(public.get_date_kit(tests.kit(1))->'my_done','[0]'::jsonb,'finished at step 0: my ticks stay');
select ok((public.get_date_nights()->>'can_plan_free')::boolean,'finished at step 0: free plan not used');
select throws_ok($$select public.date_save(tests.id(90),tests.id(91),null,null)$$,'P0001','NOT_FOUND','finished at step 0: cannot save');
select is((public.get_past_dates()->>'count')::int,0,'finished at step 0: not counted');
select tests.as_admin();
select tests.pro(1,true);
select tests.as_user(1);
select is(jsonb_array_length(public.get_past_dates()->'dates'),0,'and not listed');
-- expired in the ready check: partner ticks stay too
select public.date_start(tests.id(93),tests.kit(1),true);
select tests.as_user(2);
select public.date_prep_set(tests.kit(1),1,true);
select tests.as_admin();
update public.date_sessions set started_at=now()-interval '3 hours' where id=tests.id(93);
select private.date_tick();
select ok((tests.ses(93)).finished_at is not null,'expired in the ready check');
select is((select count(*)::int from public.date_prep where couple_id=tests.couple() and kit_id=tests.kit(1)),2,'both people keep their ticks');
select tests.as_user(1);
select is((public.get_past_dates()->>'count')::int,0,'expired at step 0: not counted');
-- pick for us: only a date that began counts as the last one done
select tests.as_admin();
select tests.wipe();
select tests.pro(1,false);
delete from public.date_kit_matches where couple_id=tests.couple();
insert into public.date_sessions(id,couple_id,kit_id,title,minutes,steps,started_at,finished_at,step) values
  (tests.id(94),tests.couple(),tests.kit(1),'a',30,'[]',now()-interval '3 days',now()-interval '3 days',1),
  (tests.id(95),tests.couple(),tests.kit(2),'b',30,'[]',now()-interval '1 day',now()-interval '1 day',0);
select tests.as_user(1);
select ok((select bool_and(private_pick <> tests.kit(1)) from (
   select (public.date_pick_for_us()->>'kit_id')::uuid as private_pick from generate_series(1,40)) p),
  'the last begun date is avoided');
select ok((select bool_or(private_pick = tests.kit(2)) from (
   select (public.date_pick_for_us()->>'kit_id')::uuid as private_pick from generate_series(1,60)) p),
  'the never-begun one is not');
-- a free plan begun is used
select tests.as_admin();
select tests.wipe();
select tests.as_user(1);
select public.date_plan(tests.id(96),tests.kit(1),now()+interval '3 days');
select public.date_start(tests.id(96),null,true);
select public.date_begin(tests.id(96));
select ok(not (public.get_date_nights()->>'can_plan_free')::boolean,'begun: free plan used');
select tests.as_admin();
delete from public.date_prep where couple_id=tests.couple();

-- ---------------------------------------------------------------- waiting to be saved
select tests.as_admin();
select tests.wipe();
select tests.pro(1,false);
select tests.as_user(1);
select public.date_start(tests.id(100),tests.kit(1),false);
select ok(public.get_date_nights()->'to_save'='null'::jsonb,'to_save: not while live');
select public.date_finish(tests.id(100));
select is(public.get_date_nights()->'to_save',
  jsonb_build_object('id',tests.id(100),'title','Walk me through your city','finished_at',now()),'to_save: shown after finishing, free too');
select tests.as_user(2);
select is(public.get_date_nights()->'to_save'->>'id',tests.id(100)::text,'to_save: for the partner too');
select tests.as_user(3);
select ok(public.get_date_nights()->'to_save'='null'::jsonb,'to_save: not for another couple');
select tests.as_user(1);
select public.date_save(tests.id(100),tests.id(101),null,null);
select ok(public.get_date_nights()->'to_save'='null'::jsonb,'to_save: gone after my save');
select public.date_start(tests.id(102),tests.kit(1),false);
select public.date_finish(tests.id(102));
select tests.as_user(2);
select public.date_save(tests.id(102),tests.id(103),null,null);
select tests.as_user(1);
select ok(public.get_date_nights()->'to_save'='null'::jsonb,'to_save: gone after the partner saves');
select public.date_start(tests.id(104),tests.kit(1),false);
select tests.as_admin();
update public.date_sessions set started_at=now()-interval '3 hours' where id=tests.id(104);
select tests.as_user(1);
select is((public.get_date_nights()->'to_save'->>'finished_at')::timestamptz,now()-interval '1 hour','to_save: past the window, not yet stamped');
select tests.as_admin();
update public.date_sessions set started_at=now()-interval '27 hours' where id=tests.id(104);
select tests.as_user(1);
select ok(public.get_date_nights()->'to_save'='null'::jsonb,'to_save: gone after 24 h');
select public.date_start(tests.id(105),tests.kit(1),true);
select public.date_finish(tests.id(105));
select ok(public.get_date_nights()->'to_save'='null'::jsonb,'to_save: not for step 0');

-- ---------------------------------------------------------------- live topic
select tests.as_admin();
select tests.wipe();
select tests.as_user(1);
select ok(not private.date_room_open(tests.couple()),'closed without a date');
select public.date_start(tests.id(70),tests.kit(1),true);
select ok(private.date_room_open(tests.couple()),'open in the ready check');
select tests.as_user(3);
select ok(not private.date_room_open(tests.couple()),'closed to another couple');

-- ---------------------------------------------------------------- writes a day
select tests.as_admin();
update private.visit_write_counts set n=1000 where user_id=tests.id(1);
select tests.as_user(1);
select throws_ok($$select public.date_kit_like(tests.kit(1),true)$$,'P0001','RATE_LIMITED','1000 writes a day');

-- ---------------------------------------------------------------- account deletion
select tests.as_admin();
select tests.wipe();
insert into public.date_kits(id,couple_id,created_by,title,minutes,steps)
  values(tests.id(80),tests.couple(),tests.id(1),'mine',30,'[{"title":"a","body":"","kind":"do"}]');
insert into public.date_prep(couple_id,user_id,kit_id,done) values(tests.couple(),tests.id(1),tests.kit(1),'{0}');
insert into public.vault_items(couple_id,created_by,kind,title) values(tests.couple(),tests.id(1),'bucket','w');
select public.svc_delete_user_content(tests.id(1));
select is((select count(*)::int from public.date_kit_likes where user_id=tests.id(1))
  +(select count(*)::int from public.date_prep where user_id=tests.id(1))
  +(select count(*)::int from public.vault_items where created_by=tests.id(1))
  +(select count(*)::int from public.date_kits where created_by=tests.id(1)),0,'own likes, prep, wishes and dates deleted');
select ok((select count(*) from public.date_kit_likes where user_id=tests.id(2))>0,'partner likes stay');
select * from finish();
rollback;
