-- Pairing tells the person who made the invite, once (migration 20261227000061_partner_joined.sql).
begin;
create extension if not exists pgtap with schema extensions;
create schema tests;
grant usage on schema tests to public;
create function tests.as_user(p_u uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_u::text, true);
  execute 'set local role authenticated';
end $f$;
create function tests.as_admin() returns void language plpgsql as $f$
begin execute 'reset role'; end $f$;
-- test user n
create function tests.u(n text) returns uuid language sql immutable as $f$
  select ('00000000-0000-0000-0053-' || lpad(n, 12, '0'))::uuid
$f$;
-- a pending invite of user p_u with a known code
create function tests.invite(p_u uuid, p_code text, p_expires timestamptz default now() + interval '1 day')
returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into public.couples (status, created_by, invite_code, invite_expires_at)
  values ('pending', p_u, p_code, p_expires) returning id into v;
  insert into public.couple_members (couple_id, user_id, role) values (v, p_u, 'owner');
  return v;
end $f$;
create function tests.rows(p_u uuid) returns int language sql as $f$
  select count(*)::int from public.notification_outbox where recipient_id = p_u and kind = 'partner_joined'
$f$;

select plan(25);

insert into auth.users (id, email)
select tests.u(n::text), 'p53-' || n || '@example.test' from generate_series(1, 10) n;
update public.profiles set timezone = 'UTC', sleep_start = '00:00', sleep_end = '00:00' where id::text like '00000000-0000-0000-0053-%';
update public.profiles set display_name = '  Sam ' where id = tests.u('2');
update public.profiles set display_name = '   ' where id = tests.u('4');
update public.profiles set display_name = 'Alex' where id = tests.u('6');
-- inviters 5 and 7 are asleep right now
update public.profiles set sleep_start = ((now() at time zone 'UTC')::time - interval '1 hour'),
                           sleep_end   = ((now() at time zone 'UTC')::time + interval '1 hour')
 where id in (tests.u('5'), tests.u('7'));

-- awake, with a name
select tests.invite(tests.u('1'), 'PJNAAA') as c1 \gset
select tests.as_user(tests.u('2'));
select is(public.join_couple_by_code('pjnaaa'), :'c1'::uuid, 'pairing succeeds');
select tests.as_admin();
select is(tests.rows(tests.u('1')), 1, 'one row for the inviter');
select is(tests.rows(tests.u('2')), 0, 'none for the joiner');
select results_eq(
  $$select title, body, silent, collapse_key from public.notification_outbox where recipient_id = tests.u('1') and kind = 'partner_joined'$$,
  $$values ('Sam joined', 'Your space is open.', false, 'partner_joined')$$, 'title with the trimmed name');
select ok((select deliver_after <= now() from public.notification_outbox where recipient_id = tests.u('1') and kind = 'partner_joined'), 'awake: due now');
select is((select payload from public.notification_outbox where recipient_id = tests.u('1') and kind = 'partner_joined'),
  jsonb_build_object('couple_id', :'c1'::uuid), 'payload has the couple id');

-- replay of the same code
select tests.as_user(tests.u('2'));
select is(public.join_couple_by_code('PJNAAA'), :'c1'::uuid, 'replay returns the couple');
select tests.as_admin();
select is(tests.rows(tests.u('1')), 1, 'replay writes no second row');

-- awake, without a name
select tests.invite(tests.u('3'), 'PJNBBB') is not null as made \gset
select tests.as_user(tests.u('4'));
do $d$ begin perform public.join_couple_by_code('PJNBBB'); end $d$;
select tests.as_admin();
select is((select title from public.notification_outbox where recipient_id = tests.u('3') and kind = 'partner_joined'),
  'Your person joined', 'title without a name');

-- asleep, with and without a name
select tests.invite(tests.u('5'), 'PJNCCC') is not null as made \gset
select tests.as_user(tests.u('6'));
do $d$ begin perform public.join_couple_by_code('PJNCCC'); end $d$;
select tests.as_admin();
select is((select title from public.notification_outbox where recipient_id = tests.u('5') and kind = 'partner_joined'),
  'Alex joined while you slept', 'asleep title');
select is((select deliver_after from public.notification_outbox where recipient_id = tests.u('5') and kind = 'partner_joined'),
  private.next_sleep_end(tests.u('5')), 'asleep: waits for the end of the sleep time');
select ok((select deliver_after > now() and not silent from public.notification_outbox where recipient_id = tests.u('5') and kind = 'partner_joined'),
  'asleep: later, and not silent');
select tests.invite(tests.u('7'), 'PJNDDD') is not null as made \gset
select tests.as_user(tests.u('8'));
do $d$ begin perform public.join_couple_by_code('PJNDDD'); end $d$;
select tests.as_admin();
select is((select title from public.notification_outbox where recipient_id = tests.u('7') and kind = 'partner_joined'),
  'Your person joined while you slept', 'asleep title without a name');

-- failures write nothing: wrong code, expired code, blocked either way
select tests.invite(tests.u('9'), 'PJNEEE', now() - interval '1 minute') is not null as made \gset
select tests.as_user(tests.u('10'));
select is(public.join_couple_by_code('PJNZZZ'), null, 'wrong code');
select is(public.join_couple_by_code('PJNEEE'), null, 'expired code');
select tests.as_admin();
update public.couples set invite_expires_at = now() + interval '1 day' where invite_code = 'PJNEEE';
insert into private.blocks (blocker_id, blocked_id, couple_id) values (tests.u('9'), tests.u('10'), gen_random_uuid());
select tests.as_user(tests.u('10'));
select is(public.join_couple_by_code('PJNEEE'), null, 'blocked by the inviter');
select tests.as_admin();
update private.blocks set blocker_id = tests.u('10'), blocked_id = tests.u('9') where blocker_id = tests.u('9');
select tests.as_user(tests.u('10'));
select throws_ok($$select public.join_couple_by_code('PJNEEE')$$, 'P0001', null, 'the joiner blocked the inviter');
select tests.as_admin();
select is(tests.rows(tests.u('9')) + tests.rows(tests.u('10')), 0, 'no row after any failure');

select is(private.notify_category('partner_joined'), null, 'cannot be switched off');
select is((select count(*)::int from public.notification_outbox where kind = 'partner_joined'
            and recipient_id::text like '00000000-0000-0000-0053-%'), 4, 'one row per pairing');

-- a space that ended sends nothing more (QA-P2-304): 6 leaves 5, who is asleep; the couple of 7 keeps its row
insert into public.notification_outbox (recipient_id, kind, title, deliver_after) values
  (tests.u('5'), 'digest', 'Good morning', now() + interval '2 hours'),
  (tests.u('6'), 'letter_sent', 'x', now() + interval '2 hours'),
  (tests.u('5'), 'entitlement_refresh', null, now() + interval '2 hours');
insert into public.notification_outbox (recipient_id, kind, title, sent_at) values (tests.u('5'), 'tap', 'old', now());
select tests.as_user(tests.u('6'));
select lives_ok($$select public.unpair_couple()$$, 'the joiner leaves again');
select tests.as_admin();
select is((select string_agg(kind, ',') from public.notification_outbox where recipient_id in (tests.u('5'), tests.u('6')) and sent_at is null),
  'entitlement_refresh', 'nothing from the ended space is still waiting');
select is((select count(*)::int from public.notification_outbox where recipient_id = tests.u('5') and kind = 'tap'), 1, 'sent ones stay as history');
select is(tests.rows(tests.u('7')), 1, 'another couple is not touched');
select ok(not has_function_privilege('authenticated', 'private.trg_drop_waiting_notifications()', 'execute'), 'not callable by the app');

select * from finish();
rollback;
