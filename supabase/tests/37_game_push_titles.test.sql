-- P2-112: game push titles (migration 20261223000045)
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
  insert into auth.users(id,email) values(p_id,p_name||'@game-titles.test');
  update public.profiles set display_name=p_name,timezone='UTC',sleep_start='00:00',sleep_end='00:00' where id=p_id;
end $$;
-- send one push to user B; p_key identifies the outbox row
create function tests.push(p_key text,p_kind text,p_data jsonb,p_urgent boolean default false) returns void language sql as $$
  select private.notify_user('00000000-0000-0000-0000-000000000372',p_kind,'gtA','gtA did a thing',p_data,p_key,p_urgent)
$$;
create function tests.title(p_key text) returns text language sql as $$
  select title from public.notification_outbox where recipient_id='00000000-0000-0000-0000-000000000372' and collapse_key=p_key
$$;
create function tests.game(p_id text) returns jsonb language sql as $$ select jsonb_build_object('game_id',p_id) $$;

select plan(22);
select tests.mkuser('00000000-0000-0000-0000-000000000371','gtA');
select tests.mkuser('00000000-0000-0000-0000-000000000372','gtB');
select tests.as_user('00000000-0000-0000-0000-000000000371');
select tests.setv('invite',(select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-000000000372');
select tests.setv('couple',public.join_couple_by_code(tests.v('invite'))::text);
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-000000000371',true,now()+interval '30 days','couple_pro_monthly','app_store','normal',false);

insert into public.games(id,couple_id,kind,created_by,ladder_day)
select ('c5370000-0000-0000-0000-00000000000'||t.n)::uuid,tests.v('couple')::uuid,t.kind,
  '00000000-0000-0000-0000-000000000371',case when t.kind='ladder' then current_date end
from (values (1,'draw_guess'),(2,'ladder'),(3,'remember'),(4,'twenty'),(5,'hunt'),(6,'story')) t(n,kind);

select tests.push('k'||n,'game',tests.game('c5370000-0000-0000-0000-00000000000'||n)) from generate_series(1,6) n;
select is(tests.title('k1'),'Draw & guess','draw_guess title');
select is(tests.title('k2'),'Daily ladder','ladder title');
select is(tests.title('k3'),'Remember us?','remember title');
select is(tests.title('k4'),'20 questions','twenty title');
select is(tests.title('k5'),'Scavenger hunt','hunt title');
select is(tests.title('k6'),'Story chain','story title');
select is((select body from public.notification_outbox where recipient_id='00000000-0000-0000-0000-000000000372' and collapse_key='k4'),'gtA did a thing','body is unchanged');
select is((select payload from public.notification_outbox where recipient_id='00000000-0000-0000-0000-000000000372' and collapse_key='k4'),
  tests.game('c5370000-0000-0000-0000-000000000004'),'payload is unchanged');

select tests.push('unknown','game',tests.game('c5370000-0000-0000-0000-0000000000ff'));
select is(tests.title('unknown'),'gtA','unknown game_id keeps the old title');
select lives_ok($$select tests.push('bad','game',tests.game('not-a-uuid'))$$,'malformed game_id does not raise');
select is(tests.title('bad'),'gtA','malformed game_id keeps the old title');
select tests.push('missing','game','{}');
select is(tests.title('missing'),'gtA','missing game_id keeps the old title');
select tests.push('empty','game',tests.game(''));
select is(tests.title('empty'),'gtA','empty game_id keeps the old title');
-- SQL null p_data is rejected by notification_outbox.payload not null, as before; JSON null is accepted
select tests.push('jsonnull','game','null'::jsonb);
select is(tests.title('jsonnull'),'gtA','JSON null data keeps the old title');
select tests.push('gt37-tap','tap',tests.game('c5370000-0000-0000-0000-000000000004'));
select is(tests.title('gt37-tap'),'gtA','non-game push is unchanged');

-- end to end: start_game has inserted the game row by the time it notifies
update public.games set status='done' where id='c5370000-0000-0000-0000-000000000004';
select tests.as_user('00000000-0000-0000-0000-000000000371');
select tests.setv('start',public.start_game('c5370000-0000-0000-0000-000000000011','twenty','{"secret":"moon","mode":"us"}')::text);
select tests.as_admin();
select is(tests.title('game:c5370000-0000-0000-0000-000000000011'),'20 questions','start_game push has the game title');
select is((select body from public.notification_outbox where recipient_id='00000000-0000-0000-0000-000000000372' and collapse_key='game:c5370000-0000-0000-0000-000000000011'),
  'gtA picked a secret for 20 questions','start_game push body is unchanged');

-- recipient asleep
update public.profiles set do_not_wake=false,
  sleep_start=((now() at time zone timezone)::time - interval '1 hour'),
  sleep_end=((now() at time zone timezone)::time + interval '1 hour')
where id='00000000-0000-0000-0000-000000000372';
select tests.push('urgent','game',tests.game('c5370000-0000-0000-0000-000000000006'),true);
select is(tests.title('urgent'),'Story chain','urgent push to a sleeping recipient gets the game title');
select tests.push('asleep','game',tests.game('c5370000-0000-0000-0000-000000000006'));
select ok((select silent and title is null and body is null and payload=tests.game('c5370000-0000-0000-0000-000000000006')
  from public.notification_outbox where recipient_id='00000000-0000-0000-0000-000000000372' and collapse_key='asleep'),'asleep recipient gets the silent row');
select is((select count(*)::int from public.notification_outbox
  where recipient_id='00000000-0000-0000-0000-000000000372' and kind='digest' and title='Good morning'),1,
  'asleep recipient gets the digest');

select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc
  where oid='private.notify_user(uuid,text,text,text,jsonb,text,boolean)'::regprocedure),
  'notify_user stays security definer with an empty search_path');
select ok(not has_function_privilege('authenticated','private.notify_user(uuid,text,text,text,jsonb,text,boolean)','execute'),
  'authenticated cannot execute notify_user');

select * from finish();
rollback;
