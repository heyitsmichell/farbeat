-- "Sets off" time on a visit (migration 20261225000058_visit_set_off.sql).
-- Runs in one transaction, so now() is constant: updated_at is aged by hand before it is checked.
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
  select ('00000000-0000-0000-0050-'||lpad(p_n::text,12,'0'))::uuid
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
  insert into auth.users(id,email) values(tests.id(p),p_name||'@setoff.test');
  update public.profiles set display_name=p_name,timezone='UTC',sleep_start='00:00',sleep_end='00:00' where id=tests.id(p);
end $$;
create function tests.couple() returns uuid language sql as $$ select tests.v('couple')::uuid $$;
-- a time from now, in whole milliseconds like the app sends
create function tests.t(p interval) returns timestamptz language sql stable as $$
  select date_trunc('milliseconds', now()) + p
$$;
-- what the app sends
create function tests.dep(p_me interval, p_partner interval default null) returns jsonb language sql stable as $$
  select jsonb_build_object('me', tests.t(p_me), 'partner', tests.t(p_partner))
$$;
-- what must be stored: user 1 and user 2
create function tests.stored(p1 interval, p2 interval default null) returns jsonb language sql stable as $$
  select jsonb_strip_nulls(jsonb_build_object(
    tests.id(1)::text, to_char(tests.t(p1) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    tests.id(2)::text, to_char(tests.t(p2) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
$$;
-- the current app: ten arguments
create function tests.save(p_arrive interval, p_departs jsonb, p_traveler text default 'me') returns jsonb language sql as $$
  select public.upsert_visit(tests.id(10), tests.t(p_arrive), null, p_traveler, 'Tokyo', null, null, null, 'booked', p_departs)
$$;
-- an older app: nine named arguments
create function tests.old_save(p_arrive interval, p_title text default 'Tokyo', p_traveler text default 'me')
returns jsonb language sql as $$
  select public.upsert_visit(p_id => tests.id(10), p_arrive_at => tests.t(p_arrive), p_leave_at => null,
    p_traveler => p_traveler, p_title => p_title, p_place => null, p_place_tz => null,
    p_travel_note => null, p_status => 'booked')
$$;
-- the oldest app: writes the couple row
create function tests.oldest_save(p_arrive interval) returns void language sql as $$
  update public.couples set next_visit_at = tests.t(p_arrive) where id = tests.couple()
$$;
create function tests.visit() returns public.visits language sql as $$
  select * from public.visits where id = tests.id(10)
$$;
create function tests.planned() returns int language sql as $$
  select count(*)::int from public.notification_outbox where recipient_id=tests.id(2) and kind='visit_planned'
$$;
create function tests.broadcasts() returns int language sql as $$
  select count(*)::int from realtime.messages where topic='couple:'||tests.v('couple') and event='visit_updated'
$$;
grant execute on all functions in schema tests to public;

select no_plan();

select tests.mkuser(n,'setoff'||n) from generate_series(1,4) n;
select tests.as_user(1);
select tests.setv('invite',(select invite_code from public.create_invite()));
select tests.as_user(2);
select tests.setv('couple',public.join_couple_by_code(tests.v('invite'))::text);
select tests.as_user(3);
select tests.setv('invite2',(select invite_code from public.create_invite()));
select tests.as_user(4);
select tests.setv('couple2',public.join_couple_by_code(tests.v('invite2'))::text);
select tests.as_admin();

-- 1. one function, and who may call what
select is((select count(*)::int from pg_proc where pronamespace='public'::regnamespace and proname='upsert_visit'),1,'exactly one upsert_visit');
select ok(not has_function_privilege('anon',oid,'execute'),'anon cannot call upsert_visit')
  from pg_proc where pronamespace='public'::regnamespace and proname='upsert_visit';
select ok(has_function_privilege('authenticated',oid,'execute'),'authenticated can call upsert_visit')
  from pg_proc where pronamespace='public'::regnamespace and proname='upsert_visit';
select ok(not has_function_privilege(r,p.oid,'execute'), r||' cannot call '||p.proname)
  from pg_proc p, unnest(array['anon','authenticated']) r
 where p.pronamespace='private'::regnamespace
   and p.proname in ('visit_depart_text','visit_departs_read','visit_departs_kept','trg_couple_visit_sync');
select is(private.visit_depart_text('2026-12-24T02:40:00+08:00'),'2026-12-23T18:40:00.000Z','the stored form');

-- 2. a new visit with a set-off, seen by both
select tests.as_user(1);
select lives_ok($$select tests.save('10 days',tests.dep('9 days'))$$,'new visit with a set-off');
select is(public.get_visit()->'visit'->'departs',tests.stored('9 days'),'I see it under my id');
select tests.as_user(2);
select is(public.get_visit()->'visit'->'departs',tests.stored('9 days'),'partner sees it under my id');

-- 3. replay, then only the set-off changes
select tests.as_admin();
update public.visits set updated_at=tests.t('-1 hour') where id=tests.id(10);
select tests.setv('planned',tests.planned()::text);
select tests.setv('casts',tests.broadcasts()::text);
select tests.as_user(1);
select tests.save('10 days',tests.dep('9 days'));
select tests.as_admin();
select is((tests.visit()).updated_at,tests.t('-1 hour'),'replay does not touch the visit');
select is(tests.broadcasts(),tests.v('casts')::int,'replay is silent');
select tests.as_user(1);
select tests.save('10 days',tests.dep('8 days'));
select tests.as_admin();
select is((tests.visit()).updated_at,now(),'a new set-off alone is saved');
select is((tests.visit()).departs,tests.stored('8 days'),'with the new time');
select is(tests.planned(),tests.v('planned')::int,'no push for a set-off');
select is(tests.broadcasts(),tests.v('casts')::int+1,'one visit_updated');

-- 4. older app, nothing about the arrival changes
update public.visits set updated_at=tests.t('-1 hour') where id=tests.id(10);
select tests.as_user(1);
select tests.old_save('10 days');
select tests.as_admin();
select is((tests.visit()).departs,tests.stored('8 days'),'nine arguments keep the set-off');
select is((tests.visit()).updated_at,tests.t('-1 hour'),'and the replay changes nothing');
select tests.as_user(1);
select tests.old_save('10 days','Osaka');
select tests.as_admin();
select is((tests.visit()).title,'Osaka','title changed');
select is((tests.visit()).departs,tests.stored('8 days'),'set-off kept with a new title');

-- 5. older app, two weeks later
select tests.as_user(1);
select lives_ok($$select tests.old_save('24 days')$$,'old app moves the arrival');
select tests.as_admin();
select is((tests.visit()).arrive_at,tests.t('24 days'),'arrival moved');
select is((tests.visit()).departs,tests.stored('22 days'),'future set-off moved with it');

-- 6. and 7. older app, already set off
select tests.as_user(1);
select tests.save('10 hours',tests.dep('-2 hours'));
select tests.old_save('11 hours');
select tests.as_admin();
select is((tests.visit()).departs,tests.stored('-2 hours'),'past set-off stays when the arrival slips');
select tests.as_user(1);
select lives_ok($$select tests.old_save('-3 hours')$$,'arrival moved before the set-off');
select tests.as_admin();
select is((tests.visit()).arrive_at,tests.t('-3 hours'),'that save succeeded');
select is((tests.visit()).departs,'{}'::jsonb,'and the set-off is dropped');
-- more than 72 hours before the new arrival
select tests.as_user(1);
select tests.save('10 hours',tests.dep('-2 hours'));
select tests.old_save('14 days');
select tests.as_admin();
select is((tests.visit()).departs,'{}'::jsonb,'a past set-off far from the new arrival is dropped');

-- 8. the oldest app: the trigger swallows errors, so check the arrival really moved
select tests.as_user(1);
select tests.save('10 days',tests.dep('9 days'));
select tests.oldest_save('24 days');
select tests.as_admin();
select is((tests.visit()).arrive_at,tests.t('24 days'),'trigger: arrival moved');
select is((tests.visit()).departs,tests.stored('23 days'),'trigger: future set-off moved with it');
select tests.as_user(1);
select tests.save('10 hours',tests.dep('-2 hours'));
select tests.oldest_save('11 hours');
select tests.as_admin();
select is((tests.visit()).arrive_at,tests.t('11 hours'),'trigger: arrival slipped');
select is((tests.visit()).departs,tests.stored('-2 hours'),'trigger: past set-off stays');
select tests.as_user(1);
select tests.oldest_save('-3 hours');
select tests.as_admin();
select is((tests.visit()).arrive_at,tests.t('-3 hours'),'trigger: arrival before the set-off saved');
select is((tests.visit()).departs,'{}'::jsonb,'trigger: set-off dropped');

-- 9. who travels
select tests.as_user(1);
select tests.save('10 days',tests.dep('9 days','8 days'),'partner');
select tests.as_admin();
select is((tests.visit()).departs,tests.stored(null,'8 days'),'only the traveller is kept');
select tests.as_user(1);
select tests.old_save('10 days','Tokyo','me');
select tests.as_admin();
select is((tests.visit()).departs,'{}'::jsonb,'older app: partner time gone when I travel instead');
select tests.as_user(1);
select tests.save('10 days',tests.dep('9 days','8 days'),'partner');
select tests.save('10 days',tests.dep('9 days','8 days'),'me');
select tests.as_admin();
select is((tests.visit()).departs,tests.stored('9 days'),'partner time gone when I travel instead');
select tests.as_user(1);
select tests.save('10 days',tests.dep('9 days','8 days'),'both');
select tests.as_admin();
select is((tests.visit()).departs,tests.stored('9 days','8 days'),'both: two times');
select tests.as_user(1);
select tests.old_save('24 days','Tokyo','both');
select tests.as_admin();
select is((tests.visit()).departs,tests.stored('23 days','22 days'),'both move with the arrival');
-- "me" and "partner" are from the caller's side
select tests.as_user(2);
select tests.save('10 days',tests.dep('9 days','8 days'),'both');
select tests.as_admin();
select is((tests.visit()).departs,tests.stored('8 days','9 days'),'saved by the partner: ids swap');

-- 10. refused input
create table tests.bad (label text, j jsonb);
grant select on tests.bad to public;
insert into tests.bad values
 ('array','[]'),('string','"x"'),('number','1'),('json null','null'),
 ('another key','{"them":null}'),('number value','{"me":1}'),('boolean value','{"me":true}'),
 ('object value','{"me":{}}'),('empty text','{"me":""}');
insert into tests.bad
select label, jsonb_build_object('me',txt) from (values
 ('no zone',to_char(tests.t('9 days') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS')),
 ('date only',to_char(tests.t('9 days'),'YYYY-MM-DD')),
 ('word','tomorrow'),('infinity','-infinity'),
 ('zone name',to_char(tests.t('9 days') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS')||' Asia/Tokyo'),
 ('no such day','2027-02-30T10:00:00Z'),('no such month','2027-13-01T10:00:00Z'),
 ('hour 25','2027-01-01T25:00:00Z'),('impossible offset','2027-01-01T10:00:00+99:00')) x(label,txt);
insert into tests.bad values
 ('at the arrival',tests.dep('10 days')),('after the arrival',tests.dep('11 days')),
 ('72 hours and a minute',tests.dep('7 days -1 minute'));
select tests.as_user(1);
select tests.save('10 days','{}','both');
select throws_ok(format('select tests.save(''10 days'',%L,''both'')',j),'P0001','INVALID_ARGS','refused: '||label)
  from tests.bad;
select throws_ok($$select tests.save('10 days',jsonb_build_object('partner',tests.t('11 days')),'both')$$,'P0001','INVALID_ARGS','partner time checked too');
select lives_ok($$select tests.save('10 days',tests.dep('7 days'))$$,'exactly 72 hours is allowed');
select is(public.get_visit()->'visit'->'departs',tests.stored('7 days'),'and stored');
-- other ways to write a zone end up in the one form
select tests.save('10 days',jsonb_build_object('me',
  to_char(tests.t('9 days') at time zone 'Asia/Singapore','YYYY-MM-DD"T"HH24:MI:SS.MS')||'+08:00'));
select is(public.get_visit()->'visit'->'departs',tests.stored('9 days'),'offset stored as UTC');

-- 11. clearing, and another couple
select tests.save('10 days','{}');
select is(public.get_visit()->'visit'->'departs','{}'::jsonb,'{} clears');
select tests.save('10 days',tests.dep('9 days'));
select tests.save('10 days','{"me":null,"partner":null}');
select is(public.get_visit()->'visit'->'departs','{}'::jsonb,'nulls clear');
select tests.save('10 days',tests.dep('9 days'));
select tests.as_user(3);
select is(public.get_visit()->>'visit',null,'another couple sees no visit');
select throws_ok($$select tests.save('10 days','{}')$$,'P0001','INVALID_ARGS','another couple cannot change it');
select throws_ok($$select tests.old_save('10 days')$$,'P0001','INVALID_ARGS','nor with nine arguments');
select tests.as_admin();
select is((tests.visit()).departs,tests.stored('9 days'),'set-off untouched');

select * from finish();
rollback;
