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
select plan(72);

select tests.mkuser(('00000000-0000-0000-0000-'||c)::uuid, 'u_'||c) from unnest(array['00000000000a','00000000000b','00000000000d','00000000000e','00000000000f','000000000010','000000000011','000000000012','000000000013']) c;

-- ===== pair A+B, A pays
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('codeA', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(lower(tests.v('codeA')))::text);
select isnt(tests.v('couple1'), null, 'join is case-insensitive and returns couple id');
select tests.as_admin();
select is((select status::text from public.couples where id = tests.v('couple1')::uuid), 'active', 'couple active after join');
select is((select count(*)::int from public.couple_members where couple_id = tests.v('couple1')::uuid and left_at is null), 2, 'two members');
select is((select is_premium from public.couples where id = tests.v('couple1')::uuid), false, 'not premium before entitlement');
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);
select is((select is_premium from public.couples where id = tests.v('couple1')::uuid), true, 'premium recomputed on entitlement');
select is((select subscribed_by_user_id from public.couples where id = tests.v('couple1')::uuid), '00000000-0000-0000-0000-00000000000a'::uuid, 'payer recorded');
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() - interval '1 day', 'couple_pro_monthly', 'app_store', 'normal', false);
select is((select is_premium from public.couples where id = tests.v('couple1')::uuid), false, 'expired entitlement revokes premium');
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);
select is((select is_premium from public.couples where id = tests.v('couple1')::uuid), true, 'premium restored');

-- Pro-gated writes allowed for either member while premium
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$insert into public.vault_items (couple_id, created_by, kind, title) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'my_sizes', 'b item')$$, 'premium: partner non-payer can write Pro content');
insert into public.vibe_checkins (couple_id, user_id, vibe) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'sleeping');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.vibe_checkins (couple_id, user_id, vibe) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'busy');
select tests.as_admin(); -- since 0067 memories are written through the server only
insert into public.memories (couple_id, user_id, kind, storage_path) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'photo', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/z.jpg');
select tests.as_user('00000000-0000-0000-0000-00000000000a');

-- ===== prompts: no repeat
select tests.setv('p1', (select prompt_id::text from public.ensure_today_prompt()));
select is((select prompt_id::text from public.ensure_today_prompt()), tests.v('p1'), 'ensure_today_prompt is idempotent');
select tests.as_admin();
update public.couple_prompts set prompt_date = (now() at time zone 'UTC')::date - 10 where couple_id = tests.v('couple1')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('p2', (select prompt_id::text from public.ensure_today_prompt()));
select tests.as_admin();
update public.couple_prompts set prompt_date = (now() at time zone 'UTC')::date - 11 where couple_id = tests.v('couple1')::uuid and prompt_date = (now() at time zone 'UTC')::date;
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('p3', (select prompt_id::text from public.ensure_today_prompt()));
select is((select count(distinct x)::int from unnest(array[tests.v('p1'), tests.v('p2'), tests.v('p3')]) x), 3, 'no prompt repeats within a couple');
select tests.as_admin();
select is((select count(*)::int from public.couple_prompts where couple_id = tests.v('couple1')::uuid), 3, 'three assignments');
-- exhaust catalog: every further day must still get a prompt (LRU, next cycle)
do $$
declare i int; n int; d date := (now() at time zone 'UTC')::date;
begin
  select count(*) into n from public.daily_prompts;
  for i in 1..n loop
    update public.couple_prompts set prompt_date = d - 100 - (select count(*)::int from public.couple_prompts where prompt_date < d - 50)
      where couple_id = tests.v('couple1')::uuid and prompt_date = d;
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
    set local role authenticated;
    perform * from public.ensure_today_prompt();
    reset role;
  end loop;
end $$;
select ok((select max(cycle) from public.couple_prompts where couple_id = tests.v('couple1')::uuid) >= 2, 'catalog exhausted: LRU recycles into next cycle');

-- ===== notifications / sleep window
delete from public.notification_outbox;
update public.profiles set timezone = 'UTC', sleep_start = ((now() at time zone 'UTC')::time - interval '1 hour'),
  sleep_end = ((now() at time zone 'UTC')::time + interval '1 hour'), do_not_wake = false
  where id = '00000000-0000-0000-0000-00000000000b';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.vibe_checkins (couple_id, user_id, vibe) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'busy');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'vibe' and silent), 1, 'asleep: silent vibe push');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'digest' and deliver_after > now()), 1, 'asleep: digest queued at sleep_end');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.vibe_checkins (couple_id, user_id, vibe) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'ready_to_call');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'vibe_urgent' and not silent), 1, 'asleep: ready_to_call is urgent alert');
update public.profiles set do_not_wake = true where id = '00000000-0000-0000-0000-00000000000b';
-- A-04 throttles urgent alerts to one per 10 minutes per pair; age the first one so this checks do-not-wake only.
update public.notification_outbox set created_at = created_at - interval '11 minutes'
  where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'vibe_urgent';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.vibe_checkins (couple_id, user_id, vibe) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'ready_to_call');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'vibe_urgent' and silent), 1, 'do-not-wake downgrades urgent to silent');
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'digest'), 1, 'single digest per sleep window');
update public.profiles set do_not_wake = false, sleep_start = ((now() at time zone 'UTC')::time + interval '3 hours'),
  sleep_end = ((now() at time zone 'UTC')::time + interval '5 hours') where id = '00000000-0000-0000-0000-00000000000b';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.vibe_checkins (couple_id, user_id, vibe) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000a', 'need_a_hug');
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where recipient_id = '00000000-0000-0000-0000-00000000000b' and kind = 'vibe' and not silent and collapse_key = 'vibe'), 1, 'awake: immediate alert with collapse key');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select public.register_push_token('ExpoPushToken[b]', 'ios');
select public.refresh_my_entitlement_request();
select tests.as_admin();
select is((select count(*)::int from public.notification_outbox where kind = 'entitlement_refresh' and sent_at is null), 1, 'refresh request queued');
create temp table claimed on commit drop as select * from public.svc_claim_due_notifications(50);
select ok(not exists (select 1 from claimed where data->>'kind' = 'entitlement_refresh'), 'claim excludes entitlement_refresh');
select ok(exists (select 1 from claimed where data->>'kind' = 'vibe' and tokens = array['ExpoPushToken[b]']), 'claim returns kind in data and tokens');
select is((select count(*)::int from public.svc_claim_due_notifications(50)), 0, 'claimed rows are not re-claimed');
select lives_ok($$select public.svc_mark_notifications_sent((select array_agg(id) from claimed))$$, 'mark sent');
select is((select count(*)::int from public.svc_claim_entitlement_refreshes(10)), 1, 'claim entitlement refreshes');
select is((select count(*)::int from public.svc_claim_entitlement_refreshes(10)), 0, 'refreshes marked sent');

-- ===== webhook events
select is(public.svc_record_webhook_event('e1', 'INITIAL_PURCHASE', 'u', 'PRODUCTION', '{}'::jsonb), 'new', 'webhook new');
select is(public.svc_record_webhook_event('e1', 'INITIAL_PURCHASE', 'u', 'PRODUCTION', '{}'::jsonb), 'retry', 'webhook retry while unprocessed');
select public.svc_mark_webhook_event('e1', 'processed', null);
select is(public.svc_record_webhook_event('e1', 'INITIAL_PURCHASE', 'u', 'PRODUCTION', '{}'::jsonb), 'duplicate_processed', 'webhook duplicate processed');
select public.svc_record_webhook_event('e2', 'RENEWAL', 'u', 'PRODUCTION', '{}'::jsonb);
select public.svc_mark_webhook_event('e2', 'failed', 'boom');
select is((select attempts from public.revenuecat_webhook_events where event_id = 'e2'), 1, 'attempts++ on failure');
select is((select count(*)::int from public.svc_pending_webhook_events(10) where event_id = 'e2'), 1, 'failed event pending');

-- ===== join flow errors
select tests.as_user('00000000-0000-0000-0000-000000000012');
select tests.setv('codeI', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select tests.setv('codeD', (select invite_code from public.create_invite()));
select is((select invite_code from public.create_invite()), tests.v('codeD'), 'create_invite returns existing pending invite');
select isnt((select invite_code from public.rotate_invite()), tests.v('codeD'), 'rotate_invite issues new code');
select tests.setv('codeD', (select invite_code from public.create_invite()));
select throws_ok($$select public.join_couple_by_code(tests.v('codeD'))$$, 'P0001', 'SELF_INVITE', 'self invite');
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select throws_ok($$select public.rotate_invite()$$, 'P0001', 'NOT_PENDING_OWNER', 'rotate requires pending owner');
select tests.as_admin();
update public.couples set invite_expires_at = now() - interval '1 hour' where created_by = '00000000-0000-0000-0000-00000000000d';
select set_config('request.headers', '{"x-forwarded-for":"9.9.9.9, 10.0.0.1"}', true);
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select is(public.join_couple_by_code(tests.v('codeD')), null, 'expired invite: INVITE_EXPIRED (null, attempt logged)');
select is(public.join_couple_by_code('AAAAAA'), null, 'unknown code: INVITE_NOT_FOUND (null, attempt logged) #2');
select is(public.join_couple_by_code('BBBBBB'), null, 'unknown #3');
select is(public.join_couple_by_code('CCCCCC'), null, 'unknown #4');
select is(public.join_couple_by_code('DDDDDD'), null, 'unknown #5');
select throws_ok($$select public.join_couple_by_code(tests.v('codeI'))$$, 'P0001', 'RATE_LIMITED', 'rate limited after 5 failures (even with valid code)');
select tests.as_admin();
select is((select count(*)::int from private.invite_attempts where user_id = '00000000-0000-0000-0000-00000000000e'), 5, 'five attempts logged');
-- QA-A10 (migration 0014): the lockout is per user; the IP only trips at 50 failures/h (see 11_qa_fixes)
select is((select count(*)::int from private.invite_attempts where ip = '9.9.9.9'), 5, 'attempts keep the IP for the 50/h backstop');
select set_config('request.headers', '', true);
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.join_couple_by_code(tests.v('codeI'))$$, 'P0001', 'ALREADY_PAIRED', 'already paired');
select throws_ok($$select public.create_invite()$$, 'P0001', 'ALREADY_PAIRED', 'create_invite while paired');

-- cross-join (sequential simulation)
select tests.as_user('00000000-0000-0000-0000-00000000000f');
select tests.setv('codeF', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-000000000010');
select tests.setv('codeG', (select invite_code from public.create_invite()));
select tests.setv('coupleX', public.join_couple_by_code(tests.v('codeF'))::text);
select tests.as_user('00000000-0000-0000-0000-00000000000f');
select is(public.join_couple_by_code(tests.v('codeG'))::text, tests.v('coupleX'), 'cross-join resolves idempotently to the same couple');
select tests.as_admin();
select is((select count(*)::int from public.couples where status = 'pending' and created_by in ('00000000-0000-0000-0000-00000000000f','00000000-0000-0000-0000-000000000010')), 0, 'loser pending couple deleted');
select is((select count(*)::int from public.couple_members where couple_id = tests.v('coupleX')::uuid), 2, 'cross-join couple has two members');

-- ===== unpair lifecycle
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select public.unpair_couple();
select tests.as_admin();
select is((select status::text from public.couples where id = tests.v('couple1')::uuid), 'archived', 'unpair archives');
select is((select is_premium from public.couples where id = tests.v('couple1')::uuid), false, 'archived couple premium cleared');
select is((select subscribed_by_user_id from public.couples where id = tests.v('couple1')::uuid), null, 'billing columns cleared');
select is((select count(*)::int from public.user_entitlements where user_id = '00000000-0000-0000-0000-00000000000a' and is_active), 1, 'payer entitlement untouched');
-- non-payer B pairs with K: no premium
select tests.as_user('00000000-0000-0000-0000-000000000013');
select tests.setv('codeK', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple2', public.join_couple_by_code(tests.v('codeK'))::text);
select tests.as_admin();
select is((select is_premium from public.couples where id = tests.v('couple2')::uuid), false, 'non-payer loses Pro after unpair');
-- payer A pairs with I: premium follows the payer
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('couple3', public.join_couple_by_code(tests.v('codeI'))::text);
select tests.as_admin();
select is((select is_premium and subscribed_by_user_id = '00000000-0000-0000-0000-00000000000a' from public.couples where id = tests.v('couple3')::uuid), true, 'payer keeps Pro in new couple');
select tests.as_user('00000000-0000-0000-0000-000000000012');
select lives_ok($$insert into public.vault_items (couple_id, created_by, kind, title) values (tests.v('couple3')::uuid, '00000000-0000-0000-0000-000000000012', 'my_sizes', 'x')$$, 'new partner can write Pro content');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select throws_ok($$insert into public.vault_items (couple_id, created_by, kind, title) values (tests.v('couple2')::uuid, '00000000-0000-0000-0000-00000000000b', 'my_sizes', 'x')$$, '42501', null, 'non-premium couple blocked from Pro writes');

-- archived couple: readable 30 days, never writable
select is((select count(*)::int from public.vibe_checkins where couple_id = tests.v('couple1')::uuid and user_id = '00000000-0000-0000-0000-00000000000b'), 1, 'former member B reads own archived vibe');
select is((select count(*)::int from public.vibe_checkins where couple_id = tests.v('couple1')::uuid and user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'former member B does not read partner archived vibes');
select is((select count(*)::int from public.couples where id = tests.v('couple1')::uuid), 1, 'archived couple row readable');
select is((select count(*)::int from public.memories where couple_id = tests.v('couple1')::uuid), 1, 'archived memories readable');
select throws_ok($$insert into public.vibe_checkins (couple_id, user_id, vibe) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'busy')$$, '42501', null, 'archived: no vibe writes');
select throws_ok($$insert into public.vault_items (couple_id, created_by, kind, title) values (tests.v('couple1')::uuid, '00000000-0000-0000-0000-00000000000b', 'my_sizes', 'x')$$, '42501', null, 'archived: no vault writes');
select is(tests.rows_affected($$update public.couples set reunion_title = 'x' where id = tests.v('couple1')::uuid$$), 0, 'archived: no couple updates');
select throws_ok($$update public.memories set caption = 'x' where couple_id = tests.v('couple1')::uuid$$, '42501', null, 'archived: no memory updates');
select is(tests.rows_affected($$delete from public.vault_items where couple_id = tests.v('couple1')::uuid$$), 0, 'archived: no vault deletes');
select tests.as_user('00000000-0000-0000-0000-00000000000f');
select is((select count(*)::int from public.vibe_checkins where couple_id = tests.v('couple1')::uuid), 0, 'outsider cannot read archived couple');

-- account deletion helper
select tests.as_admin();
-- A-01: the delete list now comes from real storage objects, not the client-written storage_path.
insert into storage.objects (bucket_id, name) values ('memories', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/z.jpg');
select ok(tests.v('couple1') is not null and 'memories/' || tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/z.jpg' = any (public.svc_delete_user_content('00000000-0000-0000-0000-00000000000a')), 'svc_delete_user_content returns storage paths');
select is((select count(*)::int from public.memories where user_id = '00000000-0000-0000-0000-00000000000a'), 0, 'authored rows deleted');
select is((select status::text from public.couples where id = tests.v('couple3')::uuid), 'archived', 'delete unpairs');

-- 30-day window then purge
update public.couples set archived_at = now() - interval '31 days' where id = tests.v('couple1')::uuid;
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((select count(*)::int from public.vibe_checkins where couple_id = tests.v('couple1')::uuid), 0, 'archived couple unreadable after 30 days');
select tests.as_admin();
select is((select count(*)::int from public.svc_purge_archived_couples() where couple_id = tests.v('couple1')::uuid), 1, 'purge removes expired archive');
select is((select count(*)::int from public.vibe_checkins where couple_id = tests.v('couple1')::uuid), 0, 'purge cascades');

select * from finish();
rollback;
