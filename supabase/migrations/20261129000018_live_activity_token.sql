-- Live Activity: store the iOS push-to-start token and send it (not Expo tokens) to APNs.
-- Server-side start also needs APNs secrets on notify-dispatch: APNS_KEY_ID, APNS_TEAM_ID, APNS_KEY_P8, APNS_BUNDLE_ID.

create or replace function public.set_live_activity_token(p_token text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); n int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p_token is null or char_length(p_token) not between 64 and 200 or p_token !~ '^[0-9a-fA-F]+$' then
    perform private.err('INVALID_TOKEN');
  end if;
  update public.push_tokens set live_activity_push_to_start_token = p_token where user_id = uid;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public.set_live_activity_token(text) from public, anon;
grant execute on function public.set_live_activity_token(text) to authenticated;

-- Server start payload now carries the props the iOS layout reads (partnerName, label, etaText, arrivalMs).
create or replace function private.enqueue_visit_live_activities()
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; v_key text; v_mins int; v_eta text;
begin
  for r in select c.id, c.next_visit_at, c.reunion_title from public.couples c
           where c.status = 'active' and c.next_visit_at is not null
             and c.next_visit_at > now() and c.next_visit_at <= now() + interval '8 hours' loop
    v_key := 'visit:' || r.id::text || ':' || extract(epoch from r.next_visit_at)::bigint::text;
    v_mins := greatest(0, round(extract(epoch from (r.next_visit_at - now())) / 60)::int);
    v_eta := case when v_mins >= 60 then (v_mins / 60)::text || 'h ' || (v_mins % 60)::text || 'm' else v_mins::text || 'm' end;
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    select m.user_id, 'visit_live_activity',
           jsonb_build_object('name', 'VisitLiveActivity', 'event', 'start', 'url', 'farbeat://visit',
             'props', jsonb_build_object(
               'partnerName', coalesce((select p.display_name from public.couple_members o
                                         join public.profiles p on p.id = o.user_id
                                        where o.couple_id = r.id and o.left_at is null and o.user_id <> m.user_id limit 1), 'They'),
               'label', coalesce(r.reunion_title, 'Visit day'),
               'etaText', v_eta,
               'arrivalMs', (extract(epoch from r.next_visit_at) * 1000)::bigint)),
           true, v_key
    from public.couple_members m
    where m.couple_id = r.id and m.left_at is null
      and not exists (select 1 from public.notification_outbox o
                      where o.recipient_id = m.user_id and o.collapse_key = v_key);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Same as 0017, except visit_live_activity rows get the APNs push-to-start tokens instead of Expo tokens.
create or replace function public.svc_claim_due_notifications(p_limit int)
returns table (id uuid, recipient_id uuid, tokens text[], title text, body text, data jsonb, silent boolean, collapse_key text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with sel as (
    select o.id from public.notification_outbox o
    where o.sent_at is null and o.deliver_after <= now()
      and o.kind <> 'entitlement_refresh'
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
      and o.attempts < 6
    order by o.deliver_after
    limit greatest(p_limit, 0)
    for update skip locked
  ), upd as (
    update public.notification_outbox o set claimed_at = now(), attempts = o.attempts + 1
    from sel where o.id = sel.id
    returning o.id, o.recipient_id, o.kind, o.title, o.body, o.payload, o.silent, o.collapse_key
  )
  select u.id, u.recipient_id,
         coalesce((select array_agg(case when u.kind = 'visit_live_activity' then t.live_activity_push_to_start_token else t.token end)
                     from public.push_tokens t
                    where t.user_id = u.recipient_id
                      and (u.kind <> 'visit_live_activity' or t.live_activity_push_to_start_token is not null)), '{}'::text[]),
         u.title, u.body,
         u.payload || jsonb_build_object('kind', u.kind),
         u.silent, u.collapse_key
  from upd u;
end $$;
revoke all on function public.svc_claim_due_notifications(int) from public, anon, authenticated;
grant execute on function public.svc_claim_due_notifications(int) to service_role;
