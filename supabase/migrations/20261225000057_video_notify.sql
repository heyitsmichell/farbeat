-- Little videos get their own notification switch (notify.videos). Before this they followed 'voice'.
-- notify_category is from 0054 (only the video mapping changes). set_my_prefs is from 0022, plus the notify keys
-- 'videos' and 'games' and the boolean 'hide_game_tally', which the app sent and the server dropped.

create or replace function private.notify_category(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'tap' then 'hearts' when 'heartbeat' then 'hearts' when 'hug' then 'hearts' when 'touch' then 'hearts'
    when 'tuck_in' then 'hearts' when 'letter_sent' then 'hearts' when 'letter_opened' then 'hearts'
    when 'prompt_answered' then 'prompt'
    when 'voice' then 'voice' when 'video' then 'videos'
    when 'doodle' then 'doodles' when 'memory_added' then 'doodles' when 'song' then 'doodles' when 'draw' then 'doodles'
    when 'listen_invite' then 'doodles' when 'listen_jam' then 'doodles'
    when 'vibe' then 'call' when 'vibe_urgent' then 'call' when 'call_proposal' then 'call'
    when 'visit_live_activity' then 'visit' when 'visit_planned' then 'visit' when 'fund_milestone' then 'visit'
    when 'ritual' then 'rituals' when 'game_round' then 'rituals' when 'date_match' then 'rituals' when 'focus' then 'rituals'
    when 'listen_date' then 'rituals'
    when 'date_planned' then 'rituals' when 'date_reminder' then 'rituals' when 'date_started' then 'rituals'
    when 'game' then 'games'
    when 'digest' then 'digest'
    else null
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
    if k not in ('look', 'calm', 'bedtime_look', 'follow_tz', 'digest_seen_at', 'tips_dismissed', 'notify', 'urgent_breaks_quiet', 'hide_game_tally') then continue; end if;
    if jsonb_typeof(v) = 'null' then cur := cur - k; continue; end if;
    if k = 'look' then
      if jsonb_typeof(v) = 'string' and (v #>> '{}') in ('system', 'light', 'dusk', 'midnight') then cur := cur || jsonb_build_object(k, v); end if;
    elsif k in ('calm', 'bedtime_look', 'follow_tz', 'urgent_breaks_quiet', 'hide_game_tally') then
      if jsonb_typeof(v) = 'boolean' then cur := cur || jsonb_build_object(k, v); end if;
    elsif k = 'notify' then
      if jsonb_typeof(v) = 'object' then
        cur_notify := coalesce(case when jsonb_typeof(cur -> 'notify') = 'object' then cur -> 'notify' end, '{}'::jsonb);
        for nk, nv in select * from jsonb_each(v) loop
          if nk in ('hearts', 'prompt', 'voice', 'doodles', 'videos', 'call', 'visit', 'rituals', 'games', 'digest') and jsonb_typeof(nv) = 'boolean' then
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

-- Anyone who had turned voice off got no video pushes. Keep that choice, once.
update public.user_prefs set prefs = jsonb_set(prefs, '{notify,videos}', 'false'::jsonb)
 where prefs -> 'notify' -> 'voice' = 'false'::jsonb and not (prefs -> 'notify') ? 'videos';
