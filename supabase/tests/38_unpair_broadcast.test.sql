-- P2-121: unpairing tells the partner's open app (migration 20261223000046)
begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
create table tests.ctx (k text primary key, v text);
grant all on tests.ctx to public;
create table tests.seen (id uuid);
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
  insert into auth.users(id,email) values(p_id,p_name||'@unpair-broadcast.test');
  update public.profiles set display_name=p_name where id=p_id;
end $$;
-- broadcasts live in realtime.messages (private.broadcast -> realtime.send); read them as admin only.
-- tests.mark() hides everything sent so far; msgs() returns what our couple got since.
create function tests.mark() returns void language sql as $$
  insert into tests.seen select id from realtime.messages
  where topic in (select 'couple:'||v from tests.ctx where k like 'couple%')
$$;
create function tests.msgs(p_couple text) returns setof realtime.messages language sql as $$
  select * from realtime.messages m
  where m.topic='couple:'||tests.v(p_couple) and m.extension='broadcast'
    and not exists (select 1 from tests.seen s where s.id=m.id)
$$;
create function tests.n(p_couple text,p_event text) returns int language sql as $$
  select count(*)::int from tests.msgs(p_couple) where event=p_event
$$;
-- realtime.send adds an 'id' key to object payloads
create function tests.body(p_couple text,p_event text) returns jsonb language sql as $$
  select payload - 'id' from tests.msgs(p_couple) where event=p_event limit 1
$$;
create function tests.gone(p_couple text) returns boolean language sql as $$
  select (select status='archived' from public.couples where id=tests.v(p_couple)::uuid)
    and (select count(*)=2 and bool_and(left_at is not null) from public.couple_members where couple_id=tests.v(p_couple)::uuid)
$$;

select plan(20);
select tests.mkuser(('00000000-0000-0000-0000-00000000380'||c)::uuid,'ub_'||c) from unnest(array['a','b','c','d','e','f']) c;
select tests.as_user('00000000-0000-0000-0000-00000000380a');
select tests.setv('invite1',(select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000380b');
select tests.setv('couple1',public.join_couple_by_code(tests.v('invite1'))::text);
select tests.as_user('00000000-0000-0000-0000-00000000380c');
select tests.setv('invite2',(select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000380d');
select tests.setv('couple2',public.join_couple_by_code(tests.v('invite2'))::text);
select tests.as_user('00000000-0000-0000-0000-00000000380e');
select tests.setv('invite3',(select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000380f');
select tests.setv('couple3',public.join_couple_by_code(tests.v('invite3'))::text);
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000380c',true,now()+interval '30 days','couple_pro_monthly','app_store','normal',false);

-- Free couple unpairs from the app
select tests.mark();
select tests.as_user('00000000-0000-0000-0000-00000000380a');
select lives_ok($$select public.unpair_couple()$$,'Free couple can unpair');
select tests.as_admin();
select is(tests.n('couple1','couple_updated'),1,'Free unpair sends exactly one couple_updated');
select is(tests.body('couple1','couple_updated'),'{"status":"archived"}'::jsonb,'payload says archived');
select ok((select bool_and(private) from tests.msgs('couple1')),'sent on the private couple topic');
select is(tests.n('couple1','entitlement_changed'),0,'Free unpair sends no entitlement_changed');
select ok(tests.gone('couple1'),'both members have left the archived couple');
select lives_ok($$select private.unpair_user('00000000-0000-0000-0000-00000000380b')$$,'unpairing the member who already left succeeds');
select is(tests.n('couple1','couple_updated'),1,'and sends nothing more');

-- Pro couple, through the function account deletion calls
select is((select is_premium from public.couples where id=tests.v('couple2')::uuid),true,'couple2 is Pro');
select tests.mark();
select lives_ok($$select private.unpair_user('00000000-0000-0000-0000-00000000380c')$$,'Pro couple can be unpaired');
select is(tests.n('couple2','couple_updated'),1,'Pro unpair sends exactly one couple_updated');
select is(tests.body('couple2','couple_updated'),'{"status":"archived"}'::jsonb,'Pro payload says archived');
select is(tests.n('couple2','entitlement_changed'),1,'Pro unpair also sends entitlement_changed');
select ok(tests.gone('couple2'),'both Pro members have left');

-- visit date change keeps the old payload
select tests.mark();
update public.couples set next_visit_at=now()+interval '10 days',reunion_title='Visit' where id=tests.v('couple3')::uuid;
select is(tests.n('couple3','couple_updated'),1,'visit change sends one couple_updated');
select ok((select b->>'reunion_title'='Visit' and (b->>'next_visit_at')::timestamptz=now()+interval '10 days' and not b ? 'status'
  from tests.body('couple3','couple_updated') b),'visit payload is unchanged');

select tests.mark();
update public.couples set anchor_timezone='Asia/Singapore' where id=tests.v('couple3')::uuid;
select is((select count(*)::int from tests.msgs('couple3')),0,'an unrelated couple update sends nothing');

-- status and title in one update
select tests.mark();
update public.couples set status='archived',archived_at=now(),reunion_title='Changed' where id=tests.v('couple3')::uuid;
select is(tests.n('couple3','couple_updated'),1,'archive plus title change sends one couple_updated');
select is(tests.body('couple3','couple_updated'),'{"status":"archived"}'::jsonb,'and it is the archive one');

select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc
  where oid='private.trg_couple_broadcast()'::regprocedure),'trigger function stays security definer with an empty search_path');

select * from finish();
rollback;
