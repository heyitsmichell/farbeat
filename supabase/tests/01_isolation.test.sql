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
create function tests.rows_affected(p_sql text) returns int language plpgsql as $f$
declare n int; begin execute p_sql; get diagnostics n = row_count; return n; end $f$;
select plan(79);

select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c']) c;
select tests.as_admin();
-- couple A+B
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);
insert into public.date_cards (id, title, mode, budget, energy) values
  ('10000000-0000-0000-0000-000000000001', 'card x', 'apart', 1, 'low'),
  ('10000000-0000-0000-0000-000000000002', 'card y', 'together', 2, 'med');

-- content as A and B
select tests.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.vibe_checkins (couple_id, user_id, vibe, note) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'missing_you', 'hi');
select tests.setv('cp', (select couple_prompt_id::text from public.ensure_today_prompt()));
insert into public.prompt_responses (couple_prompt_id, couple_id, user_id, body)
  values (tests.v('cp')::uuid, tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'a answer');
-- bucket wishes are written by RPC only since 0049
select tests.as_admin();
insert into public.vault_items (id, couple_id, created_by, kind, title) values
  ('20000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'bucket', 'see aurora');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.vault_items (id, couple_id, created_by, kind, title, secret_gift_for_user_id) values
  ('20000000-0000-0000-0000-000000000002', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'gift_idea', 'secret watch', '00000000-0000-0000-0000-00000000000b');
select tests.as_admin(); -- since 0067 memories are written through the server only
insert into public.memories (id, couple_id, user_id, kind, storage_path)
  values ('30000000-0000-0000-0000-000000000001', tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'photo', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/p.jpg');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.date_swipes (couple_id, user_id, card_id, liked)
  values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', true),
         (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000002', true);

-- ===== partner B: asymmetric vault, prompt reveal, swipes
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.vault_items where kind = 'gift_idea'), 0, 'B cannot read gift_idea meant for B');
select is((select count(*)::int from public.vault_items), 1, 'B sees only the shared bucket item');
select is((select count(*)::int from public.prompt_responses where couple_prompt_id = tests.v('cp')::uuid), 0, 'prompt answer hidden until B answered');
select is((select count(*)::int from public.date_swipes), 0, 'partner swipes invisible');
select is((select count(*)::int from public.date_matches), 0, 'no match yet');
insert into public.date_swipes (couple_id, user_id, card_id, liked)
  values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000001', true),
         (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-000000000002', false);
select is((select count(*)::int from public.date_swipes), 2, 'B sees only own swipes');
select is((select card_id from public.date_matches), '10000000-0000-0000-0000-000000000001'::uuid, 'mutual like created exactly one match');
insert into public.prompt_responses (couple_prompt_id, couple_id, user_id, body)
  values (tests.v('cp')::uuid, tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'b answer');
select is((select count(*)::int from public.prompt_responses where couple_prompt_id = tests.v('cp')::uuid), 2, 'after B answers both answers visible');
select throws_ok($$insert into public.vault_items (couple_id, created_by, kind, title, secret_gift_for_user_id) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'gift_idea', 'x', '00000000-0000-0000-0000-00000000000b')$$, '42501', null, 'gift idea for yourself rejected');
select is(tests.rows_affected('update public.prompt_responses set body = ''edited'' where user_id = ''00000000-0000-0000-0000-00000000000b'''), 0, 'B cannot edit answer once partner answered');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((select count(*)::int from public.vault_items where kind = 'gift_idea'), 1, 'A sees own secret gift idea');
select is((select count(*)::int from public.date_swipes), 2, 'A sees only own swipes');
select is((select count(*)::int from public.date_matches), 1, 'A sees the match');
select is((select count(*)::int from public.latest_vibes), 1, 'latest_vibes works for members');

-- ===== billing columns
select throws_ok($$update public.couples set is_premium = false$$, '42501', null, 'cannot update is_premium');
select throws_ok($$update public.couples set subscribed_by_user_id = null$$, '42501', null, 'cannot update subscribed_by_user_id');
select throws_ok($$update public.couples set subscription_expires_at = now()$$, '42501', null, 'cannot update subscription_expires_at');
select throws_ok($$insert into public.couples (status) values ('active')$$, '42501', null, 'cannot insert couples');
select throws_ok($$insert into public.user_entitlements (user_id, is_active) values ('00000000-0000-0000-0000-00000000000a', true)$$, '42501', null, 'cannot insert user_entitlements');
select throws_ok($$update public.user_entitlements set is_active = true$$, '42501', null, 'cannot update user_entitlements');
select lives_ok($$update public.couples set reunion_title = 'Tokyo' $$, 'can update reunion_title');
select is((select version from public.couples where id = tests.v('couple1')::uuid), 2, 'version bumped');
select throws_ok($$update public.profiles set timezone = 'Mars/Base'$$, '23514', null, 'invalid timezone rejected');
select throws_ok($$insert into public.vibe_checkins (couple_id, user_id, vibe, note) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'busy', repeat('x', 141))$$, '23514', null, 'note > 140 rejected');

-- ===== outsider C (has own pending couple)
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select public.create_invite();
select is((select count(*)::int from public.couples where id = tests.v('couple1')::uuid), 0, 'C: couples');
select is((select count(*)::int from public.couple_members where couple_id = tests.v('couple1')::uuid), 0, 'C: couple_members');
select is((select count(*)::int from public.user_entitlements where user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'C: entitlements');
select is((select count(*)::int from public.profiles where id in ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b')), 0, 'C: profiles');
select is((select count(*)::int from public.vibe_checkins), 0, 'C: vibes');
select is((select count(*)::int from public.latest_vibes), 0, 'C: latest_vibes');
select is((select count(*)::int from public.couple_prompts), 0, 'C: couple_prompts');
select is((select count(*)::int from public.prompt_responses), 0, 'C: prompt_responses');
select is((select count(*)::int from public.date_swipes), 0, 'C: date_swipes');
select is((select count(*)::int from public.date_matches), 0, 'C: date_matches');
select is((select count(*)::int from public.vault_items), 0, 'C: vault_items');
select is((select count(*)::int from public.memories), 0, 'C: memories');
select is((select count(*)::int from public.call_cards), 0, 'C (not premium): call_cards hidden');
select is((select count(*)::int from public.daily_prompts) > 0, true, 'C: catalog readable');
select throws_ok($$insert into public.vibe_checkins (couple_id, user_id, vibe) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000c', 'busy')$$, '42501', null, 'C cannot write vibes into A+B');
select throws_ok($$insert into public.vault_items (couple_id, created_by, kind, title) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000c', 'my_sizes', 'x')$$, '42501', null, 'C cannot write vault');
select throws_ok($$insert into public.memories (couple_id, user_id, kind, storage_path) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000c', 'photo', 'x')$$, '42501', null, 'C cannot write memories');
select throws_ok($$insert into public.date_swipes (couple_id, user_id, card_id, liked) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000c', '10000000-0000-0000-0000-000000000001', true)$$, '42501', null, 'C cannot write swipes');
select throws_ok($$insert into public.prompt_responses (couple_prompt_id, couple_id, user_id, body) values (tests.v('cp')::uuid, tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000c', 'x')$$, '42501', null, 'C cannot write responses');
select is(tests.rows_affected('update public.couples set reunion_title = ''hax'' where id = tests.v(''couple1'')::uuid'), 0, 'C cannot update couple');
select is(tests.rows_affected('update public.vault_items set title = ''hax'''), 0, 'C cannot update vault');
select is(tests.rows_affected('delete from public.memories'), 0, 'C cannot delete memories');
select throws_ok($$delete from public.vibe_checkins$$, '42501', null, 'vibes are append-only (no delete grant)');
select throws_ok($$insert into public.vault_items (couple_id, created_by, kind, title) values ((select private.get_my_couple_id()), '00000000-0000-0000-0000-00000000000c', 'my_sizes', 'x')$$, '42501', null, 'Pro-gated insert blocked when not premium (vault)');
select throws_ok($$insert into public.memories (couple_id, user_id, kind, storage_path) values ((select private.get_my_couple_id()), '00000000-0000-0000-0000-00000000000c', 'photo', 'x')$$, '42501', null, 'Pro-gated insert blocked when not premium (memories)');
select throws_ok($$select * from public.revenuecat_webhook_events$$, '42501', null, 'C cannot read webhook events');
select throws_ok($$select * from public.notification_outbox$$, '42501', null, 'C cannot read outbox');

-- ===== storage
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$insert into storage.objects (bucket_id, name, owner) values ('memories', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/p.jpg', '00000000-0000-0000-0000-00000000000a')$$, 'A uploads into own folder');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('memories', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000b/p.jpg')$$, '42501', null, 'A cannot upload into partner folder');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from storage.objects where bucket_id = 'memories'), 1, 'B reads couple media');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from storage.objects where bucket_id = 'memories'), 0, 'C cannot read couple media');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('memories', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000c/p.jpg')$$, '42501', null, 'C cannot upload into couple folder');
select tests.as_admin();
select throws_ok($$insert into public.vault_items (couple_id, created_by, kind, title, secret_gift_for_user_id) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'gift_idea', 'x', '00000000-0000-0000-0000-00000000000b')$$, '23514', null, 'CHECK: gift_idea must target someone else');
select throws_ok($$insert into public.vault_items (couple_id, created_by, kind, title) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'gift_idea', 'x')$$, '23514', null, 'CHECK: gift_idea needs recipient');
select is((select count(*)::int from storage.buckets where id in ('memories','avatars') and not public), 2, 'buckets private');

-- ===== anon
select tests.as_anon();
select throws_ok($$select * from public.couples$$, '42501', null, 'anon: couples');
select throws_ok($$select * from public.profiles$$, '42501', null, 'anon: profiles');
select throws_ok($$select * from public.vault_items$$, '42501', null, 'anon: vault');
select throws_ok($$select * from public.latest_vibes$$, '42501', null, 'anon: latest_vibes');
select throws_ok($$select * from public.daily_prompts$$, '42501', null, 'anon: catalog');
select throws_ok($$select public.create_invite()$$, '42501', null, 'anon: rpc');
select is((select count(*)::int from storage.objects where bucket_id = 'memories'), 0, 'anon sees no storage objects');

-- ===== svc_* not executable
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.svc_pending_webhook_events(1)$$, '42501', null, 'authenticated: svc_pending_webhook_events');
select throws_ok($$select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, null, 'p', 's', 'normal', false)$$, '42501', null, 'authenticated: svc_apply_entitlement');
select throws_ok($$select public.svc_claim_entitlement_refreshes(5)$$, '42501', null, 'authenticated: svc_claim_entitlement_refreshes');
select throws_ok($$select public.svc_claim_due_notifications(5)$$, '42501', null, 'authenticated: svc_claim_due_notifications');
select throws_ok($$select public.svc_delete_user_content('00000000-0000-0000-0000-00000000000b')$$, '42501', null, 'authenticated: svc_delete_user_content');
select throws_ok($$select public.svc_purge_archived_couples()$$, '42501', null, 'authenticated: svc_purge_archived_couples');
select tests.as_admin();
select ok(not has_function_privilege('authenticated', 'public.svc_record_webhook_event(text,text,text,text,jsonb)', 'execute'), 'authenticated lacks svc_record_webhook_event');
select ok(not has_function_privilege('anon', 'public.svc_mark_webhook_event(text,text,text)', 'execute'), 'anon lacks svc_mark_webhook_event');
select ok(not has_function_privilege('authenticated', 'public.svc_mark_notifications_sent(uuid[])', 'execute'), 'authenticated lacks svc_mark_notifications_sent');
select ok(has_function_privilege('service_role', 'public.svc_claim_entitlement_refreshes(int)', 'execute'), 'service_role has svc_claim_entitlement_refreshes');
select ok(has_function_privilege('service_role', 'public.svc_claim_due_notifications(int)', 'execute'), 'service_role has svc_claim_due_notifications');
select ok(exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages'), 'realtime.messages policy exists');
select is((select count(*)::int from pg_tables t where schemaname = 'public' and not rowsecurity), 0, 'RLS enabled on every public table');

select * from finish();
rollback;
