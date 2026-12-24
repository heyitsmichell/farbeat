-- Deleting the visit fund (migration 20261224000048_fund_delete.sql).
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
  select ('00000000-0000-0000-0040-'||lpad(p_n::text,12,'0'))::uuid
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
  insert into auth.users(id,email) values(tests.id(p),p_name||'@funddelete.test');
  update public.profiles set display_name=p_name,timezone='UTC',sleep_start='00:00',sleep_end='00:00' where id=tests.id(p);
end $$;
create function tests.funds() returns int language sql as $$
  select count(*)::int from public.visit_funds where couple_id=tests.v('couple')::uuid
$$;
create function tests.entries(p int) returns int language sql as $$
  select count(*)::int from public.visit_fund_entries where fund_id=tests.id(p)
$$;
grant execute on all functions in schema tests to public;

select no_plan();

select tests.mkuser(n,'funddel'||n) from generate_series(1,5) n;
select tests.as_user(1);
select tests.setv('invite',(select invite_code from public.create_invite()));
select tests.as_user(2);
select tests.setv('couple',public.join_couple_by_code(tests.v('invite'))::text);
select tests.as_user(3);
select tests.setv('invite2',(select invite_code from public.create_invite()));
select tests.as_user(4);
select public.join_couple_by_code(tests.v('invite2'));

-- refusals
select throws_ok($$select public.fund_delete(null)$$,'P0001','INVALID_ARGS','null id');
select tests.as_user(5);
select throws_ok($$select public.fund_delete(tests.id(10))$$,'P0001','NOT_PAIRED','unpaired');
select tests.as_admin();
set local role anon;
select throws_ok($$select public.fund_delete(tests.id(10))$$,'42501',null,'anon cannot execute');
reset role;

-- delete by the one who started it; entries go too
select tests.as_user(1);
select public.set_fund(tests.id(10),'Trip',1000,'SGD',false);
select public.fund_add(tests.id(20),100,null);
select tests.as_user(2);
select public.fund_add(tests.id(21),200,null);

-- another couple's id changes nothing and shows nothing
select tests.as_user(3);
select is(public.fund_delete(tests.id(10))->>'fund',null,'other couple sees no fund');
select tests.as_admin();
select is(tests.funds(),1,'fund still there');
select is(tests.entries(10),2,'entries still there');

select tests.as_user(1);
select is(public.fund_delete(tests.id(10))->>'fund',null,'owner deletes');
select tests.as_admin();
select is(tests.funds(),0,'fund gone');
select is(tests.entries(10),0,'entries gone');
select tests.as_user(1);
select lives_ok($$select public.fund_delete(tests.id(10))$$,'replay is harmless');

-- a new fund in another currency; an old id does not remove it
select lives_ok($$select public.set_fund(tests.id(11),'Again',5000,'JPY',false)$$,'new fund in another currency');
select is(public.fund_delete(tests.id(10))->'fund'->>'id',tests.id(11)::text,'old id returns the newer fund');
select tests.as_admin();
select is(tests.funds(),1,'newer fund stays');

-- delete by the partner
select tests.as_user(2);
select is(public.fund_delete(tests.id(11))->>'fund',null,'partner deletes');
select tests.as_admin();
select is(tests.funds(),0,'gone for the couple');

-- percent only: either partner may delete
select tests.as_user(1);
select public.set_fund(tests.id(12),'Hidden',1000,'SGD',true);
select tests.as_user(2);
select is(public.fund_delete(tests.id(12))->>'fund',null,'partner deletes a percent only fund');
select public.set_fund(tests.id(13),'Hidden too',1000,'SGD',true);
select is(public.fund_delete(tests.id(13))->>'fund',null,'the one who hid it deletes it');
select tests.as_admin();
select is(tests.funds(),0,'both gone');

-- a closed fund stays
select tests.as_user(1);
select public.set_fund(tests.id(14),'Done',1000,'SGD',false);
select tests.as_admin();
update public.visit_funds set closed_at=now() where id=tests.id(14);
select tests.as_user(1);
select lives_ok($$select public.fund_delete(tests.id(14))$$,'closed fund: no error');
select tests.as_admin();
select is(tests.funds(),1,'closed fund stays');

select * from finish();
rollback;
