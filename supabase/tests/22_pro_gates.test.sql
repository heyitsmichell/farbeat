begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
create table tests.ctx (k text primary key, v text);
grant all on tests.ctx to public;
create function tests.setv(p_k text, p_v text) returns void language sql as $f$ insert into tests.ctx values (p_k, p_v) on conflict (k) do update set v = excluded.v $f$;
create function tests.v(p_k text) returns text language sql as $f$ select v from tests.ctx where k = p_k $f$;
create function tests.as_user(p_u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_u::text, true);
  execute 'set local role authenticated';
end $f$;
create function tests.as_anon() returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
end $f$;
create function tests.as_admin() returns void language plpgsql as $f$
begin execute 'reset role'; end $f$;
create function tests.mkuser(p_id uuid, p_name text) returns void language plpgsql as $f$
begin
  insert into auth.users (id, email) values (p_id, p_name || '@example.test');
  update public.profiles set display_name = p_name where id = p_id;
end $f$;
-- runs a statement and returns the DETAIL of the error it raises ('no error' when it succeeds)
create function tests.err_detail(p_sql text) returns text language plpgsql as $f$
declare d text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return coalesce(d, 'none');
end $f$;
select plan(16);

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c','d','e']) c;
select tests.as_admin();
update public.profiles set sleep_start = '00:00', sleep_end = '00:00', timezone = 'UTC' where id::text like '00000000-0000-0000-0000-%';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
insert into public.wish_items (id, owner_id, couple_id, "text") values ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000b', tests.v('couple1')::uuid, 'a wish');

-- free couple: vault insert and wish claim are Pro
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$insert into public.vault_items (couple_id, created_by, kind, title) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'my_sizes', 'x')$$,
  '42501', null, 'vault: free couple cannot insert');
select throws_ok($$select public.claim_wish('00000000-0000-0000-0000-0000000000f1')$$, 'P0001', 'PRO_REQUIRED', 'claim_wish: free couple gets PRO_REQUIRED');
select is((select private.may_upload_voice()), true, 'voices: free user may upload the first voice');
select lives_ok($$select public.save_touch_pattern('00000000-0000-0000-0000-0000000000a1', 'one', 'blush', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'touch: free pattern 1');
select lives_ok($$select public.save_touch_pattern('00000000-0000-0000-0000-0000000000a2', 'two', 'blush', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'touch: free pattern 2');

-- Pro couple
select tests.as_admin();
update public.couples set is_premium = true where id = tests.v('couple1')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$insert into public.vault_items (couple_id, created_by, kind, title) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'my_sizes', 'x')$$, 'vault: Pro couple can insert');
select lives_ok($$select public.claim_wish('00000000-0000-0000-0000-0000000000f1')$$, 'claim_wish: Pro couple ok');
select tests.as_admin();
update public.couples set is_premium = false where id = tests.v('couple1')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.unclaim_wish('00000000-0000-0000-0000-0000000000f1')$$, 'unclaim_wish stays allowed on free');

-- first free voice, then the storage policy and the flag
select lives_ok(format($$select public.queue_morning_voice('00000000-0000-0000-0000-0000000000c1', %L, 1000)$$,
  tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v1.m4a'), 'voice: first free voice ok');
select is((select private.may_upload_voice()), false, 'voices: free user may not upload another');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('voices', %L)$$,
  tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v2.m4a'), '42501', null, 'voices storage: second free upload denied');

-- unpair and pair again with C: flags survive
select public.unpair_couple();
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select tests.setv('couple2', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok(format($$select public.queue_morning_voice('00000000-0000-0000-0000-0000000000c2', %L, 1000)$$,
  tests.v('couple2') || '/00000000-0000-0000-0000-00000000000a/v3.m4a'), 'P0001', 'PRO_REQUIRED', 'voice: re-pairing does not give a second free voice');
select throws_ok($$select public.save_touch_pattern('00000000-0000-0000-0000-0000000000a3', 'three', 'blush', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$,
  'P0001', 'PRO_REQUIRED', 'touch: re-pairing does not reset the 2 free patterns');

-- pair limit: couple1 and couple2 are 2, the third works, the fourth does not
select public.unpair_couple();
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select public.join_couple_by_code(tests.v('code'));
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.unpair_couple();
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select throws_ok(format($$select public.join_couple_by_code(%L)$$, tests.v('code')), 'P0001', 'PAIR_LIMIT', 'pair: the 4th activation in 30 days is refused');

-- urgent vs quiet hours: B asleep around now
select tests.as_admin();
update public.profiles set sleep_start = ((now() at time zone 'UTC')::time - interval '1 hour')::time,
                           sleep_end = ((now() at time zone 'UTC')::time + interval '1 hour')::time where id = '00000000-0000-0000-0000-00000000000b';
select private.notify_user('00000000-0000-0000-0000-00000000000b', 'vibe_urgent', 'u1', 'b', '{}'::jsonb, null, true);
select is((select silent from public.notification_outbox where title = 'u1'), false, 'urgent: breaks quiet hours by default');
insert into public.user_prefs (user_id, prefs) values ('00000000-0000-0000-0000-00000000000b', '{"urgent_breaks_quiet": false}') on conflict (user_id) do update set prefs = excluded.prefs;
select private.notify_user('00000000-0000-0000-0000-00000000000b', 'vibe_urgent', 'u2', 'b', '{}'::jsonb, null, true);
select is((select silent from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'vibe_urgent' and title is null order by created_at desc, id desc limit 1), true, 'urgent: held for the digest when urgent_breaks_quiet = false');

select * from finish();
rollback;
