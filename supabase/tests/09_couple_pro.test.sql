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
select plan(124);

-- fixtures: a+b paired (couple1), d+e paired (couple2), c outsider. Everything is scoped to these users.
select tests.mkuser(('00000000-0000-0000-0000-00000000000'||c)::uuid, 'user_'||c) from unnest(array['a','b','c','d','e']) c;
select tests.as_admin();
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('code', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select tests.setv('couple1', public.join_couple_by_code(tests.v('code'))::text);
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select tests.setv('code2', (select invite_code from public.create_invite()));
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select tests.setv('couple2', public.join_couple_by_code(tests.v('code2'))::text);
select tests.as_admin();
update public.profiles set sleep_start = '00:00', sleep_end = '00:00' where id::text like '00000000-0000-0000-0000-%';

-- ===================================================================== 1. FREE BASELINE
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((public.get_pro_status()->>'pro')::boolean, false, 'free: pro is false');
select is(public.get_pro_status()->>'source', 'none', 'free: source none');
select is((public.get_pro_status()->'free'->>'voice_first_used')::boolean, false, 'free: first voice not used yet');
select is((public.get_pro_status()->'free'->>'custom_touches_limit')::int, 2, 'free: custom touch limit is 2');
select is(public.get_pro_status()->'free'->'ritual_free_kinds', '["tea"]'::jsonb, 'free: only tea is a free ritual');
select is((public.get_pro_status()->'free'->>'mission_swaps_pro_only')::boolean, true, 'free: mission swaps are Pro-only');
select is((public.get_pro_status()->>'celebrate_partner_unlock')::boolean, false, 'free: nothing to celebrate');

-- ===================================================================== 2. GATES WHEN FREE
-- voice: the first one is free per sender, the second needs Pro
select lives_ok($$select public.queue_morning_voice('b0900000-0000-0000-0000-000000000001', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v1.m4a', 5000)$$, 'free: first morning voice is allowed');
select is((public.get_pro_status()->'free'->>'voice_first_used')::boolean, true, 'free: first voice now marked used');
select throws_ok($$select public.queue_morning_voice('b0900000-0000-0000-0000-000000000002', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v2.m4a', 5000)$$, 'P0001', 'PRO_REQUIRED', 'free: second morning voice is PRO_REQUIRED');
select is(tests.err_detail($$select public.queue_morning_voice('b0900000-0000-0000-0000-000000000002', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v2.m4a', 5000)$$), 'voice', 'free: voice gate names the feature');
select lives_ok($$select public.queue_morning_voice('b0900000-0000-0000-0000-000000000001', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v1.m4a', 5000)$$, 'free: replaying the first voice stays idempotent');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select lives_ok($$select public.queue_morning_voice('b0900000-0000-0000-0000-000000000003', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000b/v1.m4a', 5000)$$, 'free: the partner has their own first voice');
select tests.as_user('00000000-0000-0000-0000-00000000000a');

-- rituals: tea is free, everything else is Pro
select lives_ok($$select public.start_ritual('e0900000-0000-0000-0000-000000000001', 'tea')$$, 'free: tea ritual allowed');
select throws_ok($$select public.start_ritual(gen_random_uuid(), 'song')$$, 'P0001', 'PRO_REQUIRED', 'free: song ritual is PRO_REQUIRED');
select throws_ok($$select public.start_ritual(gen_random_uuid(), 'cook')$$, 'P0001', 'PRO_REQUIRED', 'free: cook ritual is PRO_REQUIRED');
select is(tests.err_detail($$select public.start_ritual(gen_random_uuid(), 'moon')$$), 'ritual', 'free: ritual gate names the feature');
select throws_ok($$select public.start_ritual(gen_random_uuid(), 'bogus')$$, 'P0001', 'INVALID_KIND', 'free: invalid kind still INVALID_KIND');

-- touch patterns: 2 custom free, the 3rd needs Pro, editing stays free
select lives_ok($$select public.save_touch_pattern('a0900000-0000-0000-0000-000000000001', 'One', 'sky', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'free: custom touch 1 allowed');
select lives_ok($$select public.save_touch_pattern('a0900000-0000-0000-0000-000000000002', 'Two', 'mint', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'free: custom touch 2 allowed');
select throws_ok($$select public.save_touch_pattern('a0900000-0000-0000-0000-000000000003', 'Three', 'rose', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'P0001', 'PRO_REQUIRED', 'free: custom touch 3 is PRO_REQUIRED');
select is(tests.err_detail($$select public.save_touch_pattern('a0900000-0000-0000-0000-000000000003', 'Three', 'rose', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$), 'touch', 'free: touch gate names the feature');
select lives_ok($$select public.save_touch_pattern('a0900000-0000-0000-0000-000000000001', 'One edited', 'blush', '[{"on_ms":200,"off_ms":100}]'::jsonb)$$, 'free: editing an existing custom touch is allowed');
select is((public.get_pro_status()->'free'->>'custom_touches_used')::int, 2, 'free: custom_touches_used counts the two custom patterns');
select lives_ok($$select public.send_touch(gen_random_uuid(), null)$$, 'free: the default Heart touch is always free');

-- guess: catalog free, custom Pro
select lives_ok($$select public.start_guess_round('c0900000-0000-0000-0000-000000000001', (select id from public.game_questions order by body limit 1), null, null, 0)$$, 'free: catalog guess question allowed');
select throws_ok($$select public.start_guess_round(gen_random_uuid(), null, 'Custom question?', array['x','y'], 0)$$, 'P0001', 'PRO_REQUIRED', 'free: custom guess question is PRO_REQUIRED');
select is(tests.err_detail($$select public.start_guess_round(gen_random_uuid(), null, 'Custom question?', array['x','y'], 0)$$), 'guess_custom', 'free: guess gate names the feature');

-- mission swap
select throws_ok($$select * from public.swap_mission()$$, 'P0001', 'PRO_REQUIRED', 'free: swap_mission is PRO_REQUIRED');
select is(tests.err_detail($$select * from public.swap_mission()$$), 'mission_swap', 'free: swap gate names the feature');

-- outsider is not paired: pairing errors still come first
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$select public.start_ritual(gen_random_uuid(), 'song')$$, 'P0001', 'NOT_PAIRED', 'outsider: NOT_PAIRED (not PRO_REQUIRED)');
select throws_ok($$select * from public.swap_mission()$$, 'P0001', 'NOT_PAIRED', 'outsider: swap_mission NOT_PAIRED');

-- ===================================================================== 3. LIFETIME
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, null, 'couple_pro_lifetime', 'app_store', 'normal', false);
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((public.get_pro_status()->>'pro')::boolean, true, 'lifetime: partner is Pro');
select is(public.get_pro_status()->>'source', 'lifetime', 'lifetime: source lifetime');
select is(public.get_pro_status()->>'payer_id', '00000000-0000-0000-0000-00000000000a', 'lifetime: payer is a');
select is((public.get_pro_status()->>'is_payer')::boolean, false, 'lifetime: partner is not the payer');
select ok((public.get_pro_status()->>'renews_at') is null and (public.get_pro_status()->>'expires_at') is null, 'lifetime: no renewal or expiry date');
select ok((public.get_pro_status()->>'period_type') is null and (public.get_pro_status()->>'trial_ends_at') is null, 'lifetime: no period type or trial');
select is((public.get_pro_status()->>'celebrate_partner_unlock')::boolean, true, 'lifetime: partner is celebrated');
select public.ack_pro_celebration();
select is((public.get_pro_status()->>'celebrate_partner_unlock')::boolean, false, 'lifetime: ack clears the celebration');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is((public.get_pro_status()->>'is_payer')::boolean, true, 'lifetime: payer sees is_payer');
select is((public.get_pro_status()->>'celebrate_partner_unlock')::boolean, false, 'lifetime: the payer is never celebrated');
-- every gate opens
select public.end_ritual('e0900000-0000-0000-0000-000000000001');select public.cancel_guess_round('c0900000-0000-0000-0000-000000000001');
select lives_ok($$select public.queue_morning_voice('b0900000-0000-0000-0000-000000000002', tests.v('couple1') || '/00000000-0000-0000-0000-00000000000a/v2.m4a', 5000)$$, 'pro: second morning voice allowed');
select lives_ok($$select public.start_ritual('e0900000-0000-0000-0000-000000000002', 'song')$$, 'pro: song ritual allowed');
select lives_ok($$select public.save_touch_pattern('a0900000-0000-0000-0000-000000000003', 'Three', 'rose', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'pro: third custom touch allowed');
select lives_ok($$select public.start_guess_round('c0900000-0000-0000-0000-000000000002', null, 'Custom question?', array['x','y'], 0)$$, 'pro: custom guess question allowed');
select lives_ok($$select * from public.swap_mission()$$, 'pro: swap_mission allowed');

-- ===================================================================== 4. SUBSCRIPTION / TRIAL
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', false, null, null, null, null, false);
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((public.get_pro_status()->>'pro')::boolean, false, 'lapse: revoking lifetime ends Pro');
select is(public.get_pro_status()->>'source', 'none', 'lapse: source none');
select throws_ok($$select * from public.swap_mission()$$, 'P0001', 'PRO_REQUIRED', 'lapse: new Pro creations pause again');
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '5 days', 'couple_pro_annual', 'app_store', 'trial', false, now() + interval '5 days', true);
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(public.get_pro_status()->>'source', 'subscription', 'trial: source subscription');
select is(public.get_pro_status()->>'period_type', 'trial', 'trial: period_type trial');
select ok((public.get_pro_status()->>'trial_ends_at') is not null, 'trial: trial_ends_at set');
select ok((public.get_pro_status()->>'renews_at') is not null and (public.get_pro_status()->>'expires_at') is null, 'trial: renews_at set, no expires_at while auto-renewing');
select is((public.get_pro_status()->>'celebrate_partner_unlock')::boolean, true, 'trial: partner celebrated again on the new unlock');
select public.ack_pro_celebration();
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '5 days', 'couple_pro_annual', 'app_store', 'trial', false, now() + interval '5 days', false);
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select ok((public.get_pro_status()->>'renews_at') is null and (public.get_pro_status()->>'expires_at') is not null, 'cancelled trial: expires_at set, no renews_at');
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is(public.get_pro_status()->>'period_type', 'normal', 'monthly: period_type normal');
select ok((public.get_pro_status()->>'trial_ends_at') is null, 'monthly: no trial_ends_at');

-- ===================================================================== 5. TRIAL REMINDER
select tests.as_admin();
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '5 days', 'couple_pro_annual', 'app_store', 'trial', false, now() + interval '5 days', true);
select private.enqueue_trial_reminders();
select is((select count(*)::int from public.notification_outbox where kind = 'trial_reminder' and recipient_id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')), 0, 'reminder: nothing 5 days before the trial ends');
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '40 hours', 'couple_pro_annual', 'app_store', 'trial', false, now() + interval '40 hours', true);
select private.enqueue_trial_reminders();
select is((select count(*)::int from public.notification_outbox where kind = 'trial_reminder' and recipient_id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')), 2, 'reminder: both partners notified within 48 h');
select private.enqueue_trial_reminders();
select is((select count(*)::int from public.notification_outbox where kind = 'trial_reminder' and recipient_id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')), 2, 'reminder: enqueued only once');
select is((select count(*)::int from public.notification_outbox where kind = 'trial_reminder' and recipient_id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b') and body like 'Your Farbeat Pro trial ends %. It''s $29.99 a year after that, or cancel in your store settings.'), 2, 'reminder: copy names the price and the way out');
select is((select count(distinct recipient_id)::int from public.notification_outbox where kind = 'trial_reminder' and recipient_id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')), 2, 'reminder: one row per partner');
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000a', false, null, null, null, null, false);

-- ===================================================================== 6. GIFT
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.create_gift_intent(now() - interval '1 day', 'x')$$, 'P0001', 'INVALID_OPENS_AT', 'gift: opens_at in the past rejected');
select throws_ok($$select public.create_gift_intent(now() + interval '401 days', 'x')$$, 'P0001', 'INVALID_OPENS_AT', 'gift: opens_at beyond 400 days rejected');
select throws_ok($$select public.create_gift_intent(now() + interval '1 day', repeat('n', 141))$$, 'P0001', 'INVALID_NOTE', 'gift: note over 140 characters rejected');
select lives_ok($$select public.create_gift_intent(now() + interval '1 day', repeat('n', 140))$$, 'gift: a 140 character note is fine');
select lives_ok($$select public.create_gift_intent(now() + interval '399 days', null)$$, 'gift: 399 days ahead is fine');
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select throws_ok($$select public.create_gift_intent(now(), 'x')$$, 'P0001', 'NOT_PAIRED', 'gift: unpaired user cannot create an intent');
select tests.as_admin();
delete from public.pro_gifts where from_user = '00000000-0000-0000-0000-00000000000a';
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select tests.setv('intent1', public.create_gift_intent(now() + interval '10 days', 'Happy anniversary')::text);
select tests.as_admin();
select is(public.svc_apply_gift('00000000-0000-0000-0000-00000000000a', 'TXN1', now()), tests.v('intent1')::uuid, 'gift: purchase links to the latest unconsumed intent');
select is((select until = opens_at + interval '365 days' from public.pro_gifts where transaction_id = 'TXN1'), true, 'gift: until is opens_at + 365 days');
select ok((select opens_at > now() + interval '9 days' from public.pro_gifts where transaction_id = 'TXN1'), 'gift: opens_at kept from the intent');
select is(public.svc_apply_gift('00000000-0000-0000-0000-00000000000a', 'TXN1', now()), tests.v('intent1')::uuid, 'gift: replaying the same transaction is idempotent');
select is((select count(*)::int from public.pro_gifts where from_user = '00000000-0000-0000-0000-00000000000a'), 1, 'gift: still exactly one gift row after the replay');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((public.get_pro_status()->>'pro')::boolean, false, 'gift: not Pro before it opens');
select ok((public.get_pro_status()->>'gift') is null, 'gift: the partner does not see a scheduled gift (surprise)');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select is(public.get_pro_status()->'gift'->>'note', 'Happy anniversary', 'gift: the buyer sees their scheduled gift');
-- the window opens: the cron recomputes the couple
select tests.as_admin();
update public.pro_gifts set opens_at = now() - interval '1 minute', until = now() - interval '1 minute' + interval '365 days' where transaction_id = 'TXN1';
select private.process_pro_gifts();
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((public.get_pro_status()->>'pro')::boolean, true, 'gift: Pro once the window opens');
select is(public.get_pro_status()->>'source', 'gift', 'gift: source gift');
select is(public.get_pro_status()->'gift'->>'note', 'Happy anniversary', 'gift: partner sees the note');
select is(public.get_pro_status()->'gift'->>'from_id', '00000000-0000-0000-0000-00000000000a', 'gift: from_id is the buyer');
select ok((public.get_pro_status()->>'expires_at') is not null and (public.get_pro_status()->>'renews_at') is null, 'gift: expires_at set, no renewal');
select is((public.get_pro_status()->>'celebrate_partner_unlock')::boolean, true, 'gift: partner celebrated');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select lives_ok($$select public.save_touch_pattern('a0900000-0000-0000-0000-000000000004', 'Four', 'butter', '[{"on_ms":100,"off_ms":100}]'::jsonb)$$, 'gift: Pro gates are open during the window');
-- the window ends
select tests.as_admin();
update public.pro_gifts set until = now() - interval '1 second' where transaction_id = 'TXN1';
select private.process_pro_gifts();
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((public.get_pro_status()->>'pro')::boolean, false, 'gift: Pro ends after the window');
select is(public.get_pro_status()->>'source', 'none', 'gift: source none after the window');
select tests.as_user('00000000-0000-0000-0000-00000000000a');
select throws_ok($$select public.start_ritual(gen_random_uuid(), 'moon')$$, 'P0001', 'PRO_REQUIRED', 'gift: gates close again after the window');
-- purchase without an intent opens now
select tests.as_admin();
select lives_ok($$select public.svc_apply_gift('00000000-0000-0000-0000-00000000000a', 'TXN2', now())$$, 'gift: purchase without an intent is accepted');
select is((select opens_at from public.pro_gifts where transaction_id = 'TXN2'), now(), 'gift: no intent means it opens now');
select is((select until = opens_at + interval '365 days' from public.pro_gifts where transaction_id = 'TXN2'), true, 'gift: no-intent until is opens_at + 365 days');
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select is((public.get_pro_status()->>'pro')::boolean, true, 'gift: immediately Pro when it opens now');
-- latest unconsumed intent wins
select tests.as_user('00000000-0000-0000-0000-00000000000b');
select public.create_gift_intent(now() + interval '3 days', 'first');
select public.create_gift_intent(now() + interval '4 days', 'second');
select tests.as_admin();
select public.svc_apply_gift('00000000-0000-0000-0000-00000000000b', 'TXN3', now());
select is((select note from public.pro_gifts where transaction_id = 'TXN3'), 'second', 'gift: the latest intent is the one consumed');
select is((select count(*)::int from public.pro_gifts where from_user = '00000000-0000-0000-0000-00000000000b' and transaction_id is null), 1, 'gift: the older intent stays unconsumed');
select throws_ok($$select public.svc_apply_gift('00000000-0000-0000-0000-00000000000a', null, now())$$, '22023', null, 'gift: a missing transaction id is rejected');

-- ===================================================================== 7. PAYER KEEPS PRO AFTER UNPAIR
select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000d', true, now() + interval '30 days', 'couple_pro_monthly', 'app_store', 'normal', false);
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select is((public.get_pro_status()->>'pro')::boolean, true, 'unpair: partner is Pro while paired');
select tests.as_user('00000000-0000-0000-0000-00000000000d');
select public.unpair_couple();
select is((public.get_pro_status()->>'pro')::boolean, true, 'unpair: the payer keeps Pro');
select is((public.get_pro_status()->>'is_payer')::boolean, true, 'unpair: the payer is still the payer');
select is(public.get_pro_status()->>'source', 'subscription', 'unpair: source stays subscription');
select tests.as_user('00000000-0000-0000-0000-00000000000e');
select is((public.get_pro_status()->>'pro')::boolean, false, 'unpair: the partner does not keep Pro');
select tests.as_admin();
select is((select is_active from public.user_entitlements where user_id = '00000000-0000-0000-0000-00000000000d'), true, 'unpair: the payer entitlement is untouched');

-- ===================================================================== 8. ISOLATION AND GRANTS
select tests.as_user('00000000-0000-0000-0000-00000000000c');
select is((public.get_pro_status()->>'pro')::boolean, false, 'outsider: not Pro');
select is((public.get_pro_status()->'free'->>'custom_touches_used')::int, 0, 'outsider: sees none of the couple custom touches');
select ok((public.get_pro_status()->>'gift') is null, 'outsider: sees no gift');
select lives_ok($$select public.ack_pro_celebration()$$, 'outsider: ack is a harmless no-op');
select throws_ok($$select count(*) from public.pro_gifts$$, '42501', null, 'outsider: pro_gifts is not readable');
select throws_ok($$select public.svc_apply_gift('00000000-0000-0000-0000-00000000000c', 'TXNX', now())$$, '42501', null, 'authenticated: svc_apply_gift not executable');
select throws_ok($$select public.svc_apply_entitlement('00000000-0000-0000-0000-00000000000c', true, null, 'p', 's', 'normal', false)$$, '42501', null, 'authenticated: svc_apply_entitlement not executable');
select throws_ok($$select private.require_pro(null, 'voice')$$, '42501', null, 'authenticated: private.require_pro not executable');
select tests.as_admin();
select is((select celebrate_pro from public.couple_members where user_id = '00000000-0000-0000-0000-00000000000b'), true, 'outsider ack did not clear the partner celebration');
select ok(not has_function_privilege('authenticated', 'public.svc_apply_gift(uuid,text,timestamptz)', 'execute'), 'authenticated lacks svc_apply_gift');
select ok(not has_function_privilege('anon', 'public.svc_apply_gift(uuid,text,timestamptz)', 'execute'), 'anon lacks svc_apply_gift');
select ok(has_function_privilege('service_role', 'public.svc_apply_gift(uuid,text,timestamptz)', 'execute'), 'service_role has svc_apply_gift');
select ok(not has_function_privilege('authenticated', 'public.svc_apply_entitlement(uuid,boolean,timestamptz,text,text,text,boolean,timestamptz,boolean)', 'execute'), 'authenticated lacks svc_apply_entitlement');
select ok(has_function_privilege('service_role', 'public.svc_apply_entitlement(uuid,boolean,timestamptz,text,text,text,boolean,timestamptz,boolean)', 'execute'), 'service_role has svc_apply_entitlement');
select ok(has_function_privilege('authenticated', 'public.get_pro_status()', 'execute'), 'authenticated has get_pro_status');
select ok(has_function_privilege('authenticated', 'public.create_gift_intent(timestamptz,text)', 'execute'), 'authenticated has create_gift_intent');
select ok(has_function_privilege('authenticated', 'public.ack_pro_celebration()', 'execute'), 'authenticated has ack_pro_celebration');
select ok(not has_function_privilege('anon', 'public.get_pro_status()', 'execute'), 'anon lacks get_pro_status');
select ok(not has_function_privilege('anon', 'public.create_gift_intent(timestamptz,text)', 'execute'), 'anon lacks create_gift_intent');
select ok(not has_function_privilege('anon', 'public.ack_pro_celebration()', 'execute'), 'anon lacks ack_pro_celebration');
select ok(not has_function_privilege('authenticated', 'private.enqueue_trial_reminders()', 'execute'), 'authenticated lacks enqueue_trial_reminders');
select ok(not has_function_privilege('authenticated', 'private.process_pro_gifts()', 'execute'), 'authenticated lacks process_pro_gifts');
select tests.as_anon();
select throws_ok($$select public.get_pro_status()$$, '42501', null, 'anon: get_pro_status denied');
select throws_ok($$select public.create_gift_intent(now(), 'x')$$, '42501', null, 'anon: create_gift_intent denied');
select tests.as_admin();

select * from finish();
rollback;
