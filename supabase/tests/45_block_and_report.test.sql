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
create function tests.as_admin() returns void language plpgsql as $f$
begin execute 'reset role'; end $f$;
create function tests.mkuser(p_id uuid, p_name text) returns void language plpgsql as $f$
begin
  insert into auth.users (id, email) values (p_id, p_name || '@example.test');
  update public.profiles set display_name = p_name where id = p_id;
end $f$;
select plan(38);
select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c']) c;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();

insert into public.memories (id, couple_id, user_id, kind, storage_path, caption) values
  ('c0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'photo', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/p.jpg', 'From A'),
  ('c0000000-0000-0000-0000-000000000002', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'photo', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/q.jpg', 'Also from A');
insert into public.letters (id, couple_id, author_id, recipient_id, title, unlock_type, opened_at) values
  ('d0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'Opened', 'feeling', now()),
  ('d0000000-0000-0000-0000-000000000002', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'Sealed', 'feeling', null);
insert into public.letter_bodies (letter_id, body) values
  ('d0000000-0000-0000-0000-000000000001', 'Hurtful words'), ('d0000000-0000-0000-0000-000000000002', 'Secret');
insert into public.morning_voices (id, couple_id, sender_id, recipient_id, storage_path, duration_ms, deliver_after, released_at) values
  ('e0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'x/y.m4a', 1000, now() - interval '1 minute', now()),
  ('e0000000-0000-0000-0000-000000000002', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'x/z.m4a', 1000, now() + interval '1 hour', null);
insert into public.doodles (id, couple_id, sender_id, recipient_id, kind, photo_path) values
  ('f0000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'photo', 'x/d.jpg');

-- private tables
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select * from private.reports$$, '42501', null, 'nobody reads reports from the app');
select throws_ok($$select * from private.blocks$$, '42501', null, 'nobody reads blocks from the app');

-- report items
select lives_ok($$select public.report('10000000-0000-0000-0000-000000000001','memory','c0000000-0000-0000-0000-000000000001',null,null,'  Not okay ')$$, 'report a photo');
select lives_ok($$select public.report('10000000-0000-0000-0000-000000000001','memory','c0000000-0000-0000-0000-000000000001',null,null,'again')$$, 'a retry does nothing');
select is((select count(*)::int from public.memories), 1, 'the reported photo is hidden for the reporter, the other stays');
select lives_ok($$select public.report('10000000-0000-0000-0000-000000000002','letter','d0000000-0000-0000-0000-000000000001',null,'hurtful',null)$$, 'report an opened letter');
select is((select count(*)::int from public.letters where title = 'Opened'), 0, 'the letter is hidden');
select is((select count(*)::int from public.letter_bodies where letter_id = 'd0000000-0000-0000-0000-000000000001'), 0, 'its words too');
select throws_ok($$select public.report('10000000-0000-0000-0000-000000000003','letter','d0000000-0000-0000-0000-000000000002',null,null,null)$$, 'P0001', 'REPORT_NOT_FOUND', 'a sealed letter cannot be reported');
select lives_ok($$select public.report('10000000-0000-0000-0000-000000000004','voice','e0000000-0000-0000-0000-000000000001',null,null,null)$$, 'report a voice note');
select throws_ok($$select public.report('10000000-0000-0000-0000-000000000005','voice','e0000000-0000-0000-0000-000000000002',null,null,null)$$, 'P0001', 'REPORT_NOT_FOUND', 'a voice note on its way is not revealed');
select is((select count(*)::int from public.morning_voices), 0, 'the voice note is hidden');
select lives_ok($$select public.report('10000000-0000-0000-0000-000000000006','doodle','f0000000-0000-0000-0000-000000000001',null,null,null)$$, 'report a drawing');
select is((select count(*)::int from public.doodles), 0, 'the drawing is hidden');
select throws_ok($$select public.report('10000000-0000-0000-0000-000000000007','memory',null,null,null,null)$$, 'P0001', 'INVALID_ARGS', 'an item report needs an item');
select throws_ok($$select public.report('10000000-0000-0000-0000-000000000007','person',null,tests.v('couple1')::uuid,'silly',null)$$, 'P0001', 'INVALID_ARGS', 'unknown reason');
select lives_ok($$select public.report('10000000-0000-0000-0000-000000000007','person',null,tests.v('couple1')::uuid,'intimate','Help')$$, 'report the person');
select ok(private.is_reported_object('memories', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/p.jpg'), 'the reported file is kept');
select ok(not private.is_reported_object('memories', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/q.jpg'), 'other files are not held');

select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from public.memories), 2, 'the sender still sees both, so nothing gives the report away');
select throws_ok($$select public.report('10000000-0000-0000-0000-000000000008','memory','c0000000-0000-0000-0000-000000000001',null,null,null)$$, 'P0001', 'REPORT_NOT_FOUND', 'not your own item');
select throws_ok($$select public.report('10000000-0000-0000-0000-000000000001','person',null,tests.v('couple1')::uuid,null,null)$$, 'P0001', 'ID_CONFLICT', 'somebody else''s report id');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$select public.report('10000000-0000-0000-0000-000000000009','memory','c0000000-0000-0000-0000-000000000002',null,null,null)$$, 'P0001', 'REPORT_NOT_FOUND', 'a stranger cannot report it');
select throws_ok($$select public.block_partner(tests.v('couple1')::uuid)$$, 'P0001', 'NOT_PAIRED', 'a stranger cannot block');
select tests.as_admin();
select is((select note || '|' || (snapshot->>'caption') from private.reports where id = '10000000-0000-0000-0000-000000000001'), 'Not okay|From A', 'note and content are kept');
select is((select snapshot->>'body' from private.reports where kind = 'letter'), 'Hurtful words', 'the letter''s words are kept');

-- block
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.block_partner(tests.v('couple1')::uuid)$$, 'block');
select lives_ok($$select public.block_partner(tests.v('couple1')::uuid)$$, 'blocking twice is fine');
select is((select name || '|' || couple_id from public.get_my_blocks()), 'user_a|' || tests.v('couple1'), 'listed by name, with the space they shared');
select tests.setv('codeb', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from public.get_my_blocks()), 0, 'the blocked person sees no block');
select ok((select not left_by_me from public.get_my_ended_couple()), 'they see that the space ended');
select is(public.join_couple_by_code(tests.v('codeb')), null, 'they get the same answer as for a wrong code');
select tests.setv('codea', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$select public.join_couple_by_code(tests.v('codea'))$$, 'P0001', 'YOU_BLOCKED_THEM', 'the blocker is told how to undo it');

-- a new space survives a late block from the old one
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select tests.setv('couple2', public.join_couple_by_code(tests.v('codeb'))::text);
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.unblock_person('00000000-0000-0000-0000-00000000000a')$$, 'unblock');
select is((select count(*)::int from public.get_my_blocks()), 0, 'the list is empty');
select lives_ok($$select public.block_partner(tests.v('couple1')::uuid)$$, 'block from the ended space');
select tests.as_admin();
select is((select status::text from public.couples where id = tests.v('couple2')::uuid), 'active', 'the new space is untouched');
select is((select count(*)::int from private.reports where reporter_id = '00000000-0000-0000-0000-00000000000b'), 5, 'reports outlive the space');
select * from finish();
rollback;
