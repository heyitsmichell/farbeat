-- Per-type notification settings (2026-11-30).
-- Stored in user_prefs.prefs as  notify: {hearts,prompt,voice,doodles,call,visit,rituals,digest: boolean}  and
-- urgent_breaks_quiet: boolean. Absent = on. A category set to false is dropped at claim time (never sent).

-- One place for kind -> category. NULL = never suppressed (silent data kinds, account/billing kinds).
create or replace function private.notify_category(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'tap' then 'hearts' when 'heartbeat' then 'hearts' when 'hug' then 'hearts' when 'touch' then 'hearts'
    when 'tuck_in' then 'hearts' when 'letter_sent' then 'hearts' when 'letter_opened' then 'hearts'
    when 'prompt_answered' then 'prompt'
    when 'voice' then 'voice'
    when 'doodle' then 'doodles' when 'memory_added' then 'doodles'
    when 'vibe' then 'call' when 'vibe_urgent' then 'call' when 'call_proposal' then 'call'
    when 'visit_live_activity' then 'visit'
    when 'ritual' then 'rituals' when 'game_round' then 'rituals' when 'date_match' then 'rituals'
    when 'digest' then 'digest'
    else null  -- entitlement_refresh, weather_updated, trial_reminder and anything new: never suppressed
  end
$$;

create or replace function public.set_my_prefs(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  cur jsonb; k text; v jsonb; clean_arr jsonb; item jsonb; nk text; nv jsonb; cur_notify jsonb;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if p is null or jsonb_typeof(p) <> 'object' then perform private.err('INVALID_PREFS'); end if;
  if octet_length(p::text) > 4096 then perform private.err('PREFS_TOO_LARGE'); end if;
  insert into public.user_prefs (user_id) values (uid) on conflict (user_id) do nothing;
  select prefs into cur from public.user_prefs where user_id = uid for update;
  for k, v in select * from jsonb_each(p) loop
    if k not in ('look', 'calm', 'bedtime_look', 'follow_tz', 'digest_seen_at', 'tips_dismissed', 'notify', 'urgent_breaks_quiet') then continue; end if;
    if jsonb_typeof(v) = 'null' then cur := cur - k; continue; end if;
    if k = 'look' then
      if jsonb_typeof(v) = 'string' and (v #>> '{}') in ('system', 'light', 'dusk', 'midnight') then cur := cur || jsonb_build_object(k, v); end if;
    elsif k in ('calm', 'bedtime_look', 'follow_tz', 'urgent_breaks_quiet') then
      if jsonb_typeof(v) = 'boolean' then cur := cur || jsonb_build_object(k, v); end if;
    elsif k = 'notify' then
      if jsonb_typeof(v) = 'object' then
        cur_notify := coalesce(case when jsonb_typeof(cur -> 'notify') = 'object' then cur -> 'notify' end, '{}'::jsonb);
        for nk, nv in select * from jsonb_each(v) loop
          if nk in ('hearts', 'prompt', 'voice', 'doodles', 'call', 'visit', 'rituals', 'digest') and jsonb_typeof(nv) = 'boolean' then
            cur_notify := cur_notify || jsonb_build_object(nk, nv);
          end if;
        end loop;
        cur := cur || jsonb_build_object('notify', cur_notify);
      end if;
    elsif k = 'digest_seen_at' then
      if jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$' then cur := cur || jsonb_build_object(k, v); end if;
    elsif k = 'tips_dismissed' then
      if jsonb_typeof(v) = 'array' then
        clean_arr := '[]'::jsonb;
        for item in select * from jsonb_array_elements(v) loop
          exit when jsonb_array_length(clean_arr) >= 20;
          if jsonb_typeof(item) = 'string' and char_length(item #>> '{}') between 1 and 40 then clean_arr := clean_arr || jsonb_build_array(item); end if;
        end loop;
        cur := cur || jsonb_build_object(k, clean_arr);
      end if;
    end if;
  end loop;
  update public.user_prefs set prefs = cur, updated_at = now() where user_id = uid;
  return cur;
end $$;
revoke all on function public.set_my_prefs(jsonb) from public, anon;
grant execute on function public.set_my_prefs(jsonb) to authenticated;

-- Same as 0018 (visit_live_activity token join intact), plus: due rows whose recipient switched that category off are
-- marked sent (sent_at = now(), exactly what the dispatcher does after a delivery) and never returned.
create or replace function public.svc_claim_due_notifications(p_limit int)
returns table (id uuid, recipient_id uuid, tokens text[], title text, body text, data jsonb, silent boolean, collapse_key text)
language plpgsql security definer set search_path = '' as $$
begin
  update public.notification_outbox o set sent_at = now()
  where o.sent_at is null and o.deliver_after <= now()
    and private.notify_category(o.kind) is not null
    and exists (select 1 from public.user_prefs up
                where up.user_id = o.recipient_id
                  and jsonb_typeof(up.prefs -> 'notify') = 'object'
                  and (up.prefs -> 'notify') -> private.notify_category(o.kind) = 'false'::jsonb);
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
