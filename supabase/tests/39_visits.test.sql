-- Phase 3a: visit planner and visit fund (migration 20261223000047_visits.sql).
-- Runs in one transaction, so now() is constant and "made just now" means "made in this transaction".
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
  select ('00000000-0000-0000-0039-'||lpad(p_n::text,12,'0'))::uuid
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
  insert into auth.users(id,email) values(tests.id(p),p_name||'@visits.test');
  update public.profiles set display_name=p_name,timezone='UTC',sleep_start='00:00',sleep_end='00:00' where id=tests.id(p);
end $$;
create function tests.pro(p int,p_on boolean) returns void language sql as $$
  select public.svc_apply_entitlement(tests.id(p),p_on,now()+case when p_on then interval '30 days' else -interval '1 day' end,
    'couple_pro_monthly','app_store','normal',false)
$$;
-- admin-only reads
create function tests.couple() returns uuid language sql as $$ select tests.v('couple')::uuid $$;
create function tests.open_visit() returns public.visits language sql as $$
  select * from public.visits where couple_id=tests.couple() and status in ('thinking','booked')
$$;
create function tests.outbox(p int,p_kind text) returns int language sql as $$
  select count(*)::int from public.notification_outbox where recipient_id=tests.id(p) and kind=p_kind
$$;
grant execute on all functions in schema tests to public;

select no_plan();

select tests.mkuser(n,'visit'||n) from generate_series(1,5) n;
select tests.as_user(1);
select tests.setv('invite',(select invite_code from public.create_invite()));
select tests.as_user(2);
select tests.setv('couple',public.join_couple_by_code(tests.v('invite'))::text);
select tests.as_user(3);
select tests.setv('invite2',(select invite_code from public.create_invite()));
select tests.as_user(4);
select tests.setv('couple2',public.join_couple_by_code(tests.v('invite2'))::text);
select tests.as_admin();

-- 1. no table access; anon and unpaired are refused
select ok(not has_table_privilege(r,'public.'||t,p), r||' cannot '||p||' '||t)
  from unnest(array['anon','authenticated']) r,
       unnest(array['visits','visit_items','visit_days','visit_funds','visit_fund_entries']) t,
       unnest(array['select','insert','update','delete']) p;
create table tests.rpc (q text);
grant select on tests.rpc to public;
insert into tests.rpc values
 ($q$select public.upsert_visit(tests.id(900),now()+interval '5 days',null,'both',null,null,null,null,'thinking')$q$),
 ($q$select public.cancel_visit(tests.id(900))$q$), ($q$select public.get_visit()$q$), ($q$select public.get_visit_history()$q$),
 ($q$select public.visit_item_add(tests.id(901),tests.id(900),'idea','x',null)$q$),
 ($q$select public.visit_item_toggle(tests.id(901),true)$q$), ($q$select public.visit_item_remove(tests.id(901))$q$),
 ($q$select public.visit_item_move(tests.id(901),null,1)$q$), ($q$select public.visit_day_set(tests.id(900),current_date,'special',null)$q$),
 ($q$select public.set_fund(tests.id(902),'x',1000,'SGD',false)$q$), ($q$select public.get_fund()$q$),
 ($q$select public.fund_add(tests.id(903),1,null)$q$), ($q$select public.fund_undo(tests.id(903))$q$);
select tests.as_user(5);
select throws_ok(q,'P0001','NOT_PAIRED','unpaired: '||q) from tests.rpc;
select tests.as_admin();
set local role anon;
select throws_ok(q,'42501',null,'anon: '||q) from tests.rpc;
reset role;

-- 2. RPC writes the visit and the shipped app's columns
select tests.as_user(1);
select lives_ok($$select public.upsert_visit(tests.id(10),now()+interval '10 days',null,'me','  Tokyo  ','Shinjuku','Asia/Singapore',null,'thinking')$$,'create a visit');
select lives_ok($$select public.upsert_visit(tests.id(10),now()+interval '10 days',null,'me','Tokyo','Shinjuku','Asia/Singapore',null,'thinking')$$,'replay');
select throws_ok($$select public.upsert_visit(tests.id(11),now()+interval '11 days',null,'me',null,null,null,null,null)$$,'P0001','VISIT_EXISTS','one open visit');
select throws_ok($$select public.upsert_visit(tests.id(10),now()+interval '10 days',null,'me',null,null,'Nowhere/City',null,null)$$,'P0001','INVALID_ARGS','unknown zone');
select throws_ok($$select public.upsert_visit(tests.id(10),now()-interval '2 days',null,'me',null,null,null,null,null)$$,'P0001','INVALID_ARGS','past arrival');
select tests.as_admin();
select is((select count(*)::int from public.visits where couple_id=tests.couple()),1,'one visit after replay');
select ok((select c.next_visit_at=now()+interval '10 days' and c.reunion_title='Tokyo' from public.couples c where id=tests.couple()),'couples synced');
select is((tests.open_visit()).traveler_id,tests.id(1),'traveler is me');
select is(tests.outbox(2,'visit_planned'),1,'partner told once');

select tests.as_user(3);
select throws_ok($$select public.upsert_visit(tests.id(10),now()+interval '10 days',null,'me',null,null,null,null,null)$$,'P0001','INVALID_ARGS','another couple cannot reuse the id');
select throws_ok($$select public.cancel_visit(tests.id(10))$$,'P0001','NOT_FOUND','another couple cannot cancel');
select throws_ok($$select public.visit_item_add(tests.id(20),tests.id(10),'idea','x',null)$$,'P0001','NOT_FOUND','another couple cannot add');
select throws_ok($$select public.visit_day_set(tests.id(10),current_date,'special',null)$$,'P0001','NOT_FOUND','another couple cannot tag a day');

-- 4. free: undated ideas only
select tests.as_user(1);
select lives_ok($$select public.visit_item_add(tests.id(20),tests.id(10),'idea','Ramen',null)$$,'free idea');
select throws_ok($$select public.visit_item_add(tests.id(21),tests.id(10),'pack','Socks',null)$$,'P0001','PRO_REQUIRED','packing is Pro');
select throws_ok($$select public.visit_item_add(tests.id(22),tests.id(10),'shared_pack','Camera',null)$$,'P0001','PRO_REQUIRED','shared packing is Pro');
select throws_ok($$select public.visit_item_move(tests.id(20),((now()+interval '10 days') at time zone 'Asia/Singapore')::date,1)$$,'P0001','PRO_REQUIRED','dating an idea is Pro');
select throws_ok($$select public.visit_day_set(tests.id(10),((now()+interval '10 days') at time zone 'Asia/Singapore')::date,'special',null)$$,'P0001','PRO_REQUIRED','day tags are Pro');
select tests.as_admin();
select tests.pro(1,true);
select tests.as_user(1);
select lives_ok($$select public.visit_item_add(tests.id(21),tests.id(10),'pack','Secret socks',null)$$,'Pro packing');
select lives_ok($$select public.visit_item_add(tests.id(22),tests.id(10),'shared_pack','Camera',null)$$,'Pro shared packing');
select lives_ok($$select public.visit_item_move(tests.id(20),((now()+interval '10 days') at time zone 'Asia/Singapore')::date,1)$$,'Pro dates an idea');
select lives_ok($$select public.visit_day_set(tests.id(10),((now()+interval '10 days') at time zone 'Asia/Singapore')::date,'special','Arrival')$$,'Pro tags a day');
select lives_ok($$select public.visit_item_add(tests.id(21),tests.id(10),'pack','Secret socks',null)$$,'item replay');
select throws_ok($$select public.visit_item_move(tests.id(20),null,-1)$$,'P0001','INVALID_ARGS','position below range');
select throws_ok($$select public.visit_item_move(tests.id(20),null,1000001)$$,'P0001','INVALID_ARGS','position above range');
-- no leave time yet: days are bounded to 366 after arrival
select lives_ok($$select public.visit_day_set(tests.id(10),((now()+interval '10 days') at time zone 'Asia/Singapore')::date+366,'ordinary',null)$$,'day 366 allowed');
select throws_ok($$select public.visit_day_set(tests.id(10),((now()+interval '10 days') at time zone 'Asia/Singapore')::date+367,'ordinary',null)$$,'P0001','INVALID_ARGS','day 367 refused');

-- 3. private packing
select tests.as_user(2);
select ok(not (public.get_visit()->'items') @> jsonb_build_array(jsonb_build_object('id',tests.id(21))),'partner does not see private packing');
select is(jsonb_array_length(public.get_visit()->'items'),2,'partner sees the shared items');
select throws_ok($$select public.visit_item_toggle(tests.id(21),true)$$,'P0001','NOT_FOUND','partner cannot tick it');
select throws_ok($$select public.visit_item_move(tests.id(21),null,5)$$,'P0001','NOT_FOUND','partner cannot move it');
select throws_ok($$select public.visit_item_remove(tests.id(21))$$,'P0001','NOT_FOUND','partner cannot remove it');
select throws_ok($$select public.visit_item_add(tests.id(21),tests.id(10),'idea','probe',null)$$,'P0001','NOT_FOUND','replaying the id reveals nothing');
select tests.as_user(1);
select public.visit_item_toggle(tests.id(21),true);
select tests.as_admin();
select is((select count(*)::int from realtime.messages where topic='couple:'||tests.v('couple') and payload->>'item_id'=tests.id(21)::text),0,'no broadcast for private packing');
select ok(exists(select 1 from realtime.messages where topic='couple:'||tests.v('couple') and payload->>'item_id'=tests.id(22)::text),'shared items are broadcast');

-- 8. after_visit needs a leave time
select tests.as_user(1);
select throws_ok($$insert into public.letters(id,couple_id,author_id,recipient_id,title,unlock_type) values(tests.id(30),tests.couple(),tests.id(1),tests.id(2),'After','after_visit')$$,'P0001','NO_VISIT','no leave time');
select public.upsert_visit(tests.id(10),now()+interval '10 days',now()+interval '20 days','me','Tokyo','Shinjuku','Asia/Singapore',null,'booked');
select lives_ok($$insert into public.letters(id,couple_id,author_id,recipient_id,title,unlock_type,visit_id) values(tests.id(30),tests.couple(),tests.id(1),tests.id(2),'After','after_visit',tests.id(999))$$,'seal for after goodbye');
insert into public.letter_bodies(letter_id,body) values(tests.id(30),'hello');
select tests.as_user(2);
select is((select count(*)::int from public.letter_bodies where letter_id=tests.id(30)),0,'body unreadable before');
select throws_ok($$select public.open_letter(tests.id(30))$$,'P0001','LETTER_LOCKED','locked before');
select tests.as_admin();
select is((select visit_id from public.letters where id=tests.id(30)),tests.id(10),'the server picks the visit');
select ok(exists(select 1 from public.notification_outbox where recipient_id=tests.id(2) and body='visit1 sealed a letter for after goodbye 💌'),'push copy');

-- 4. lapsed: tick, clear a day and remove still work
select tests.pro(1,false);
select tests.as_user(2);
select lives_ok($$select public.visit_item_toggle(tests.id(20),true)$$,'lapsed tick');
select lives_ok($$select public.visit_item_move(tests.id(20),null,1)$$,'lapsed clear day');
select lives_ok($$select public.visit_item_remove(tests.id(22))$$,'lapsed remove');
select throws_ok($$select public.visit_item_add(tests.id(23),tests.id(10),'shared_pack','Hat',null)$$,'P0001','PRO_REQUIRED','lapsed add blocked');
select public.visit_item_toggle(tests.id(20),false);

-- 2. the shipped app writes couples directly
select tests.as_user(1);
select lives_ok($$update public.couples set next_visit_at=now()+interval '25 days' where id=tests.couple()$$,'old app moves the date');
select tests.as_admin();
select ok((select arrive_at=now()+interval '25 days' and leave_at is null and id=tests.id(10) from tests.open_visit()),'open visit moved, stale leave dropped');
select tests.as_user(1);
update public.couples set reunion_title='Osaka' where id=tests.couple();
select tests.as_admin();
select is((tests.open_visit()).title,'Osaka','title follows');
select tests.as_user(1);
select lives_ok($$update public.couples set next_visit_at=null where id=tests.couple()$$,'old app clears');
select tests.as_admin();
select is((select status from public.visits where id=tests.id(10)),'cancelled','clearing cancels');
select tests.as_user(1);
select lives_ok($$update public.couples set next_visit_at=now()-interval '3 days' where id=tests.couple()$$,'old app sets a past date');
select tests.as_admin();
select is((select count(*)::int from public.visits where couple_id=tests.couple()),1,'a past date makes no visit');
select tests.as_user(2);
select throws_ok($$select public.open_letter(tests.id(30))$$,'P0001','LETTER_LOCKED','still locked while cancelled');
select tests.as_user(1);
select lives_ok($$update public.couples set next_visit_at=now()+interval '30 days' where id=tests.couple()$$,'old app plans again');
select tests.as_admin();
select is((select count(*)::int from public.visits where couple_id=tests.couple()),2,'exactly one new visit');
select tests.setv('v2',(tests.open_visit()).id::text);
select is((select count(*)::int from public.visit_items where visit_id=tests.v('v2')::uuid),2,'ideas and packing carried over');
select is((select visit_id::text from public.letters where id=tests.id(30)),tests.v('v2'),'letter re-linked');

-- 5, 6. fund
select tests.as_user(1);
select lives_ok($$select public.set_fund(tests.id(40),'Flights',1000,'SGD',false)$$,'create fund');
select is(public.fund_add(tests.id(41),333,'first')->'fund'->>'percent','33','percent rounds down');
select is(public.fund_add(tests.id(41),333,'first')->'fund'->>'total_minor','333','replayed add counts once');
select throws_ok($$select public.set_fund(tests.id(40),null,null,'JPY',null)$$,'P0001','CURRENCY_LOCKED','currency lock');
select throws_ok($$select public.set_fund(tests.id(47),'Other',5000,'SGD',true)$$,'P0001','FUND_EXISTS','a second id cannot edit the active fund');
select tests.as_admin();
select ok((select count(*)=1 and bool_and(id=tests.id(40) and title='Flights' and target_minor=1000 and percent_only_by is null)
  from public.visit_funds where couple_id=tests.couple()),'active fund unchanged');
select tests.as_user(1);
select tests.as_user(2);
select throws_ok($$select public.fund_undo(tests.id(41))$$,'P0001','NOT_FOUND','only your own entry');
select is(public.fund_add(tests.id(42),666,null)->'fund'->>'percent','99','999 of 1000 is 99');
select is(public.fund_add(tests.id(43),1,null)->'fund'->>'percent','100','reached');
select tests.as_admin();
select is(tests.outbox(1,'fund_milestone'),1,'milestone push');
select tests.as_user(2);
select public.fund_undo(tests.id(43));
select tests.as_admin();
select ok((select reached_at is null and reached_notified_at is not null from public.visit_funds where id=tests.id(40)),'undo clears reached only');
select tests.as_user(2);
select public.fund_add(tests.id(44),500,null);
select is(public.get_fund()->'fund'->>'percent','100','capped at 100');
select tests.as_admin();
select is(tests.outbox(1,'fund_milestone')+tests.outbox(2,'fund_milestone'),1,'once per fund');
update public.visit_fund_entries set created_at=now()-interval '24 hours' where id=tests.id(42);
update public.visit_fund_entries set created_at=now()-interval '23 hours 59 minutes' where id=tests.id(44);
select tests.as_user(2);
select throws_ok($$select public.fund_undo(tests.id(42))$$,'P0001','UNDO_EXPIRED','24 hours old');
select lives_ok($$select public.fund_undo(tests.id(44))$$,'just under 24 hours');

select tests.as_admin();
create function tests.hidden(j jsonb) returns boolean language sql as $$
  select j->'fund'->>'target_minor' is null and j->'fund'->>'total_minor' is null
     and (j->'fund'->>'percent_only')::boolean
     and not exists (select 1 from jsonb_array_elements(j->'entries') e where e->>'amount_minor' is not null)
$$;
grant execute on function tests.hidden(jsonb) to public;
select tests.as_user(1);
select ok(tests.hidden(public.set_fund(tests.id(40),null,null,null,true)),'set_fund hides amounts');
select ok(tests.hidden(public.get_fund()),'setter sees no amounts');
select tests.as_user(2);
select ok(tests.hidden(public.get_fund()),'partner sees no amounts');
select ok(tests.hidden(public.fund_add(tests.id(45),2,null)),'fund_add hides amounts');
select ok(tests.hidden(public.fund_undo(tests.id(45))),'fund_undo hides amounts');
select throws_ok($$select public.set_fund(tests.id(40),null,null,null,false)$$,'P0001','PERCENT_ONLY_LOCKED','partner cannot show amounts');
select throws_ok($$select public.set_fund(tests.id(40),null,2000,null,null)$$,'P0001','PERCENT_ONLY_LOCKED','partner cannot probe the total through the target');
select ok(tests.hidden(public.set_fund(tests.id(40),'Flights home',null,null,true)),'partner re-sending true does not take ownership');
select tests.as_user(1);
select is(public.set_fund(tests.id(40),null,null,null,false)->'fund'->>'total_minor','999','the setter can show amounts');
select public.fund_add(tests.id(46),1,null);

-- 7. finishing, with a reunion letter waiting
select tests.as_admin();
select tests.pro(1,true);
select tests.as_user(1);
insert into public.letters(id,couple_id,author_id,recipient_id,title,unlock_type) values(tests.id(31),tests.couple(),tests.id(1),tests.id(2),'Together','reunion');
insert into public.letter_bodies(letter_id,body) values(tests.id(31),'hi');
select tests.as_admin();
update public.visits set arrive_at=now()-interval '5 days',leave_at=now()-interval '1 day' where id=tests.v('v2')::uuid;
update public.couples set next_visit_at=now()-interval '5 days' where id=tests.couple();
select tests.setv('sent',(select count(*)::text from public.notification_outbox where recipient_id in (tests.id(1),tests.id(2))));
select tests.setv('couple_row',(select row(next_visit_at,reunion_title,version)::text from public.couples where id=tests.couple()));
select ok(private.finish_due_visits()>=1,'due visits finish');
select is(private.finish_due_visits(),0,'nothing left');
select private.finish_visit(tests.v('v2')::uuid);
select is((select count(*)::int from public.cargo_items where couple_id=tests.couple() and reason='visit'),2,'one postcard and one stub');
select is((select count(*)::text from public.notification_outbox where recipient_id in (tests.id(1),tests.id(2))),tests.v('sent'),'finishing sends nothing');
select is((select row(next_visit_at,reunion_title,version)::text from public.couples where id=tests.couple()),tests.v('couple_row'),'couples untouched');
select ok((select closed_at is not null from public.visit_funds where id=tests.id(40)),'reached fund closes');
select tests.as_user(2);
select lives_ok($$select public.open_letter(tests.id(30))$$,'after_visit opens, following the moved leave time');
select lives_ok($$select public.open_letter(tests.id(31))$$,'reunion letter still opens');
select is((select count(*)::int from public.letter_bodies where letter_id=tests.id(30)),1,'body readable after');

-- a finished visit stays finished
select throws_ok($$select public.upsert_visit(tests.v('v2')::uuid,now()+interval '10 days',null,'me',null,null,null,null,null)$$,'P0001','NOT_FOUND','cannot edit a finished visit');
select throws_ok($$select public.cancel_visit(tests.v('v2')::uuid)$$,'P0001','NOT_FOUND','cannot cancel a finished visit');
select tests.as_admin();
select is((select status from public.visits where id=tests.v('v2')::uuid),'done','still done');
select tests.as_user(2);

-- 9. soft landing
select ok(public.get_visit()->>'soft_landing_until' is not null,'soft landing reported');
select tests.as_admin();
insert into public.games(id,couple_id,kind,state,created_by) values(tests.id(50),tests.couple(),'draw_guess','{}',tests.id(1));
insert into public.games(id,couple_id,kind,state,created_by,created_at) values(tests.id(51),tests.couple(),'story','{}',tests.id(1),now()-interval '1 day');
select private.notify_user(tests.id(2),'game','a','invite',jsonb_build_object('game_id',tests.id(50)),'t50');
select private.notify_user(tests.id(2),'game','a','turn',jsonb_build_object('game_id',tests.id(51)),'t51');
select is((select array_agg(silent) from public.notification_outbox where collapse_key='t50'),array[true],'invite is silent');
select is((select array_agg(silent) from public.notification_outbox where collapse_key='t51'),array[false],'a turn is not');
update public.visits set arrive_at=now()-interval '9 days',leave_at=now()-interval '4 days' where id=tests.v('v2')::uuid;
select private.notify_user(tests.id(2),'game','a','invite',jsonb_build_object('game_id',tests.id(50)),'t50b');
select is((select array_agg(silent) from public.notification_outbox where collapse_key='t50b'),array[false],'normal after 3 days');

-- 10. history
insert into public.visits(id,couple_id,arrive_at,leave_at,place_tz,status,title) values
  (tests.id(60),tests.v('couple2')::uuid,'2026-12-24 18:40+08','2027-01-02 11:15+08','Asia/Singapore','done','Newest'),
  (tests.id(61),tests.v('couple2')::uuid,'2026-05-01 10:00+08','2026-05-03 10:00+08','Asia/Singapore','done','Older');
select tests.as_user(3);
select is(jsonb_array_length(public.get_visit_history()->'visits'),1,'free gets one');
select is(public.get_visit_history()->>'older_count','1','and a count');
select is(public.get_visit_history()->'visits'->0->>'nights','9','nine nights');
select tests.as_admin();
select tests.pro(3,true);
select tests.as_user(3);
select is(jsonb_array_length(public.get_visit_history()->'visits'),2,'Pro gets all');
select is(public.get_visit_history()->>'older_count','0','nothing hidden');

-- daily write limit
select tests.as_admin();
insert into private.visit_write_counts(user_id,day,n) values(tests.id(3),(now() at time zone 'UTC')::date,999)
  on conflict(user_id,day) do update set n=excluded.n;
select tests.as_user(3);
select lives_ok($$select public.set_fund(tests.id(70),'Trip',1000,'SGD',false)$$,'the 1000th write is allowed');
select throws_ok($$select public.set_fund(tests.id(70),'Trip two',null,null,null)$$,'P0001','RATE_LIMITED','the 1001st is refused');
select lives_ok($$update public.couples set next_visit_at=now()+interval '40 days' where id=tests.v('couple2')::uuid$$,'old app still saves at the limit');
select tests.as_admin();
select ok(exists(select 1 from public.visits where couple_id=tests.v('couple2')::uuid and status='thinking' and arrive_at=now()+interval '40 days'),'and the visit follows');

-- push cap
delete from private.visit_write_counts where user_id=tests.id(3);
select tests.setv('v3',(select id::text from public.visits where couple_id=tests.v('couple2')::uuid and status='thinking'));
delete from public.notification_outbox where recipient_id=tests.id(4) and kind='visit_planned';
insert into public.notification_outbox(recipient_id,kind,payload,silent) select tests.id(4),'visit_planned','{}',true from generate_series(1,10);
select tests.as_user(3);
select lives_ok($$select public.upsert_visit(tests.v('v3')::uuid,now()+interval '50 days',null,'me',null,null,null,null,null)$$,'save succeeds at the push cap');
select tests.as_admin();
select is(tests.outbox(4,'visit_planned'),10,'11th push skipped');
select ok((select arrive_at=now()+interval '50 days' from public.visits where id=tests.v('v3')::uuid),'the date was saved');

-- 12. account deletion
select tests.as_admin();
select public.svc_delete_user_content(tests.id(1));
select is((select count(*)::int from public.visit_items where owner_id=tests.id(1) or created_by=tests.id(1)),0,'items removed');
select is((select count(*)::int from public.visit_fund_entries where user_id=tests.id(1)),0,'entries removed');
select ok(exists(select 1 from public.visit_fund_entries where user_id=tests.id(2)),'partner entries stay');

select * from finish();
rollback;
