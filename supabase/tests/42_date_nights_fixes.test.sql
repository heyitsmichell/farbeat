-- Date night fixes (migration 20261224000050_date_nights_fixes.sql).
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
  select ('00000000-0000-0000-0042-'||lpad(p_n::text,12,'0'))::uuid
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

-- ---------------------------------------------------------------- Portrait swap
select is((select steps->2 from public.date_kits where id=tests.kit(4)),
  '{"title":"Draw each other","body":"On paper or on your phone. No peeking.","kind":"timer","seconds":300,"feature":null,"first":null}'::jsonb,
  'step 3 is a 5 minute timer');
select is((select jsonb_agg(s->>'title' order by n) from public.date_kits k, jsonb_array_elements(k.steps) with ordinality e(s,n) where k.id=tests.kit(4)),
  '["Settle in","Study each other","Draw each other","The big reveal","Name your portrait"]'::jsonb,'other steps and order kept');
select ok((select private.date_steps_ok(steps,false) from public.date_kits where id=tests.kit(4)),'steps still valid');

-- ---------------------------------------------------------------- prep, both directions
select tests.as_user(1);
select public.date_prep_set(tests.kit(1),0,true);
select public.date_prep_set(tests.kit(1),1,true);
select public.date_prep_set(tests.kit(1),1,false);
select public.date_prep_set(tests.kit(1),1,true);
select tests.as_admin();
select is(tests.casts(),0,'partial edits send nothing');
select tests.as_user(1);
select public.date_prep_set(tests.kit(1),2,true);
select tests.as_admin();
select is(tests.casts(),1,'becoming complete is announced');
select tests.as_user(1);
select public.date_prep_set(tests.kit(1),2,true);
select tests.as_admin();
select is(tests.casts(),1,'a repeat is not');
select tests.as_user(1);
select public.date_prep_set(tests.kit(1),0,false);
select tests.as_admin();
select is(tests.casts(),2,'no longer complete is announced');
select tests.as_user(1);
select public.date_prep_set(tests.kit(1),1,false);
select public.date_prep_set(tests.kit(1),1,false);
select tests.as_admin();
select is(tests.casts(),2,'further unticks are not');
select tests.as_user(2);
select ok(not (public.get_date_kit(tests.kit(1))->>'partner_ready')::boolean,'partner sees not ready');

-- ---------------------------------------------------------------- a hand tick takes over
select tests.as_admin();
select tests.pro(1,true);
select tests.as_user(1);
select public.bucket_add(tests.id(50),'Aurora');
select public.upsert_visit(tests.id(61),now()+interval '10 days',null,'me',null,null,null,null,null);
select public.bucket_to_visit(tests.id(60),tests.id(50));
select public.visit_item_toggle(tests.id(60),true);
select tests.as_admin();
select ok((select wish_ticked from public.visit_items where id=tests.id(60)),'the idea ticked the wish');
select tests.setv('c',tests.casts()::text);
select tests.as_user(1);
select public.bucket_done(tests.id(50),true);
select tests.as_admin();
select ok(not (select wish_ticked from public.visit_items where id=tests.id(60)),'same value by hand clears the flag');
select is(tests.casts(),tests.v('c')::int,'without a broadcast');
select tests.as_user(1);
select public.visit_item_toggle(tests.id(60),false);
select is(public.get_bucket()->'wishes'->0->>'done','true','unticking the idea no longer unticks the wish');
select public.bucket_done(tests.id(50),false);
select is(public.get_bucket()->'wishes'->0->>'done','false','hand untick');
select tests.as_admin();
select is(tests.casts(),tests.v('c')::int+1,'a visible change is announced');
select tests.as_user(3);
select throws_ok($$select public.bucket_done(tests.id(50),false)$$,'P0001','NOT_FOUND','another couple');
select tests.as_admin();
set local role anon;
select throws_ok($$select public.bucket_done(tests.id(50),false)$$,'42501',null,'anon: bucket_done');
select throws_ok($$select public.date_prep_set(tests.kit(1),0,true)$$,'42501',null,'anon: date_prep_set');
reset role;

select * from finish();
rollback;
