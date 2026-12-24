-- 0052 hides a reported item by read policy, but these three functions read past the policies (found on the Pixel, QA-P2-176).

-- Reported by anyone: the memory game is played by both, so a reported item leaves it for both. Nobody is told why.
create function private.is_reported(p_kind text, p_item uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.reports r where r.kind = p_kind and r.item_id = p_item)
$$;
revoke all on function private.is_reported(text, uuid) from public, anon, authenticated;
create index reports_item_idx on private.reports (kind, item_id) where item_id is not null;

-- Unchanged apart from the reported check.
create or replace function public.latest_doodle_for_me()
returns table (id uuid, sender_id uuid, kind text, svg jsonb, photo_path text, caption text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  return query
    select d.id, d.sender_id, d.kind, d.svg, d.photo_path, d.caption, d.created_at
      from public.doodles d
     where d.recipient_id = uid and d.couple_id = v_couple
       and not private.reported_by_me('doodle', d.id)
     order by d.created_at desc, d.id desc
     limit 1;
end $$;

create or replace function public.get_past_dates()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_count int;
begin
  select o_couple into v_couple from private.require_pair(uid);
  select count(*) into v_count from public.date_sessions s
   where s.couple_id = v_couple and s.started_at is not null and s.step >= 1 and private.date_finished_at(s) is not null;
  if not private.is_couple_premium(v_couple) then
    return jsonb_build_object('dates', '[]'::jsonb, 'count', v_count);
  end if;
  return jsonb_build_object('count', v_count, 'dates', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', s.id, 'kit_id', s.kit_id, 'title', s.title, 'started_at', s.started_at,
             'caption', m.caption, 'storage_path', m.storage_path, 'playable', s.kit_id is not null)
           order by s.started_at desc)
      from (select * from public.date_sessions x
             where x.couple_id = v_couple and x.started_at is not null and x.step >= 1 and private.date_finished_at(x) is not null
             order by x.started_at desc limit 200) s
      left join public.memories m on m.id = s.memory_id and not private.reported_by_me('memory', m.id)), '[]'::jsonb));
end $$;

create or replace function public.start_game(p_client_id uuid, p_kind text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_tz text; v_anchor_tz text; v_month date; v_current_month date; v_game public.games;
  v_choices jsonb; v_secret jsonb; v_state jsonb; v_result jsonb; v_name text;
  v_counts jsonb; v_items jsonb; v_questions jsonb := '[]'::jsonb; v_answers jsonb := '[]'::jsonb;
  v_item jsonb; v_opts jsonb; v_ans int; v_prompt text; v_i int := 0; v_total int;
  v_secret_text text; v_mode text; v_prompt_id text; v_prompt_text text; v_hours int; v_deadline timestamptz; v_expired record; v_initial_line text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_client_id is null then perform private.err('INVALID_ARGS'); end if;
  if p_kind is null or p_kind not in ('draw_guess','remember','twenty','hunt','story') then perform private.err('INVALID_KIND'); end if;
  if p_args is not null and (jsonb_typeof(p_args)<>'object' or octet_length(p_args::text)>1024) then perform private.err('INVALID_ARGS'); end if;
  perform pg_advisory_xact_lock(hashtextextended('game-start:' || uid::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('game-open:' || v_couple::text || ':' || p_kind, 0));
  select * into v_game from public.games where id = p_client_id;
  if found then
    if v_game.created_by <> uid or v_game.couple_id <> v_couple then perform private.err('ID_CONFLICT'); end if;
    if v_game.kind <> p_kind then perform private.err('ID_CONFLICT'); end if;
    if p_kind = 'draw_guess' then
      select data -> 'choices' into v_choices from private.game_secrets where game_id = p_client_id;
      return jsonb_build_object('id',p_client_id,'kind',p_kind,'choices',coalesce(v_choices,'[]'::jsonb));
    end if;
    if p_kind='remember' then return jsonb_build_object('id',p_client_id,'kind',p_kind,'questions',v_game.state->'questions'); end if;
    return jsonb_build_object('id',p_client_id,'kind',p_kind);
  end if;
  if p_kind='hunt' then
    for v_expired in update public.games set status='done',finished_at=now(),result=jsonb_build_object('expired',true)
      where couple_id=v_couple and kind='hunt' and status='open' and (state->>'deadline')::timestamptz<now()
      returning id
    loop
      perform private.broadcast(v_couple,'game_done',jsonb_build_object('game_id',v_expired.id,'status','done','result',jsonb_build_object('expired',true)));
    end loop;
  end if;
  if exists (select 1 from public.games where couple_id = v_couple and kind = p_kind and status = 'open') then
    perform private.err('GAME_OPEN');
  end if;
  select timezone into v_tz from public.profiles where id = uid;
  if (select count(*) from public.games where created_by = uid
      and (created_at at time zone coalesce(v_tz,'UTC'))::date = (now() at time zone coalesce(v_tz,'UTC'))::date) >= 20 then
    perform private.err('RATE_LIMITED');
  end if;
  if p_kind = 'draw_guess' then
    select jsonb_agg(jsonb_build_object('level', level, 'word', word) order by level)
      into v_choices from (
        select distinct on (level) level, word from public.game_words
         where lang = 'en' and level in ('easy','medium','hard') order by level, random()
      ) w;
    if jsonb_array_length(coalesce(v_choices,'[]'::jsonb)) <> 3 then perform private.err('GAME_DATA_UNAVAILABLE'); end if;
    v_state := jsonb_build_object('phase','pick','drawer',uid,'misses',0,'hint','');
    v_secret := jsonb_build_object('choices',v_choices);
    insert into public.games (id,couple_id,kind,turn_user,state,created_by)
      values (p_client_id,v_couple,p_kind,uid,v_state,uid);
    insert into private.game_secrets (game_id,data) values (p_client_id,v_secret);
    v_result := jsonb_build_object('id',p_client_id,'kind',p_kind,'choices',v_choices);
  elsif p_kind='remember' then
    perform private.require_pro(v_couple,'game_remember');
    select anchor_timezone into v_anchor_tz from public.couples where id=v_couple;
    select jsonb_build_object(
      'songs',(select count(*) from public.songs where couple_id=v_couple and nullif(btrim(title),'') is not null),
      'memories',(select count(*) from public.memories where couple_id=v_couple and nullif(btrim(caption),'') is not null and not private.is_reported('memory',id)),
      'letters',(select count(*) from public.letters where couple_id=v_couple and nullif(btrim(title),'') is not null and not private.is_reported('letter',id)),
      'doodles',(select count(*) from public.doodles where couple_id=v_couple and nullif(btrim(caption),'') is not null and not private.is_reported('doodle',id))
    ) into v_counts;
    v_current_month:=date_trunc('month',now() at time zone v_anchor_tz)::date;
    select jsonb_agg(jsonb_build_object('category',category,'label',label,'month_start',month_start) order by random()),count(*)
      into v_items,v_total
      from (
        select category,label,min(month_start) month_start
          from (
            select 'song'::text category,btrim(title) label,date_trunc('month',created_at at time zone v_anchor_tz)::date month_start
              from public.songs where couple_id=v_couple and nullif(btrim(title),'') is not null
            union all
            select 'memory',btrim(caption),date_trunc('month',coalesce(milestone_date::timestamp,created_at at time zone v_anchor_tz))::date
              from public.memories where couple_id=v_couple and nullif(btrim(caption),'') is not null and not private.is_reported('memory',id)
            union all
            select 'letter',btrim(title),date_trunc('month',created_at at time zone v_anchor_tz)::date
              from public.letters where couple_id=v_couple and nullif(btrim(title),'') is not null and not private.is_reported('letter',id)
            union all
            select 'doodle',btrim(caption),date_trunc('month',created_at at time zone v_anchor_tz)::date
              from public.doodles where couple_id=v_couple and nullif(btrim(caption),'') is not null and not private.is_reported('doodle',id)
          ) history_items
         group by category,label
        having count(distinct month_start)=1
      ) single_month_items
     where month_start<=v_current_month;
    if v_total < 5 then
      raise exception using errcode='P0001', message='NOT_ENOUGH_HISTORY', detail=v_counts::text;
    end if;
    for v_item in select value from jsonb_array_elements(v_items) limit 5 loop
      v_month:=(v_item->>'month_start')::date;
      v_prompt := case v_item->>'category'
        when 'song' then 'When did we share this song?'
        when 'memory' then 'When did we save this memory?'
        when 'letter' then 'When did we write this letter?'
        else 'When did we make this doodle?' end;
      with distinct_months as (
        select distinct (item->>'month_start')::date month_start
          from jsonb_array_elements(v_items) as items(item)
         where (item->>'month_start')::date<>v_month
      ), other_months as (
        select month_start from distinct_months
         order by abs(month_start-v_month),random()
         limit 3
      ), fallback_months as (
        select month_start from (
          select (v_month+make_interval(months=>n::int))::date month_start
            from generate_series(-3,3) n
           where n<>0
             and (v_month+make_interval(months=>n::int))::date<=v_current_month
             and not exists (select 1 from other_months o where o.month_start=(v_month+make_interval(months=>n::int))::date)
        ) candidates
         order by random()
         limit greatest(0,3-(select count(*) from other_months))
      ), choices as (
        select v_month month_start,true correct
        union all select month_start,false from other_months
        union all select month_start,false from fallback_months
      ), ranked as (
        select month_start,correct,row_number() over (order by random())-1 idx from choices
      )
      select jsonb_agg(to_char(month_start,'Mon YYYY') order by idx),max(idx) filter (where correct)
        into v_opts,v_ans from ranked;
      v_questions := v_questions || jsonb_build_array(jsonb_build_object('i',v_i,'prompt',v_prompt,
        'item',jsonb_build_object('category',v_item->>'category','label',v_item->>'label'),'options',v_opts));
      v_answers := v_answers || to_jsonb(v_ans);
      v_i := v_i + 1;
    end loop;
    v_state := jsonb_build_object('questions',v_questions,'answered','[]'::jsonb);
    insert into public.games (id,couple_id,kind,turn_user,state,created_by)
      values (p_client_id,v_couple,p_kind,null,v_state,uid);
    insert into private.game_secrets (game_id,data) values (p_client_id,jsonb_build_object('answers',v_answers));
    v_name := coalesce(nullif(private.display_name_of(uid),''),'They');
    perform private.notify_user(v_to,'game',v_name,v_name || ' started a Remember us? game',
      jsonb_build_object('couple_id',v_couple,'game_id',p_client_id,'kind',p_kind),'game:' || p_client_id::text);
    v_result := jsonb_build_object('id',p_client_id,'kind',p_kind,'questions',v_questions);
  elsif p_kind='twenty' then
    perform private.require_pro(v_couple,'game_twenty');
    if (p_args-'secret'-'mode')<>'{}'::jsonb or jsonb_typeof(p_args->'secret') is distinct from 'string' or jsonb_typeof(p_args->'mode') is distinct from 'string' then perform private.err('INVALID_ARGS'); end if;
    v_secret_text:=btrim(p_args->>'secret'); v_mode:=p_args->>'mode';
    if char_length(v_secret_text) not between 1 and 60 or v_secret_text~E'[\r\n]' or v_mode not in ('us','any') then perform private.err('INVALID_ARGS'); end if;
    v_state:=jsonb_build_object('holder',uid,'mode',v_mode,'asked',0,'phase','ask','pending',null);
    insert into public.games (id,couple_id,kind,turn_user,state,created_by) values (p_client_id,v_couple,'twenty',v_to,v_state,uid);
    insert into private.game_secrets (game_id,data) values (p_client_id,jsonb_build_object('secret',v_secret_text));
    v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
    perform private.notify_user(v_to,'game',v_name,v_name||' picked a secret for 20 questions',jsonb_build_object('couple_id',v_couple,'game_id',p_client_id,'kind','twenty'),'game:'||p_client_id::text);
    v_result:=jsonb_build_object('id',p_client_id,'kind','twenty');
  elsif p_kind='hunt' then
    perform private.require_pro(v_couple,'game_hunt');
    if (p_args-'prompt_id'-'custom'-'hours')<>'{}'::jsonb or jsonb_typeof(p_args->'hours') is distinct from 'number' or (p_args->>'hours') not in ('1','3','6','12','24') or ((p_args?'prompt_id')=(p_args?'custom')) then perform private.err('INVALID_ARGS'); end if;
    v_hours:=(p_args->>'hours')::int;
    if p_args?'prompt_id' then
      if jsonb_typeof(p_args->'prompt_id') is distinct from 'string' then perform private.err('INVALID_ARGS'); end if;
      v_prompt_id:=p_args->>'prompt_id'; select body into v_prompt_text from public.game_prompts where id=v_prompt_id and kind='hunt' and lang='en';
      if not found then perform private.err('INVALID_ARGS'); end if;
    else
      if jsonb_typeof(p_args->'custom') is distinct from 'string' then perform private.err('INVALID_ARGS'); end if;
      v_prompt_text:=btrim(p_args->>'custom');
      if char_length(v_prompt_text) not between 3 and 120 or v_prompt_text~E'[\r\n]' then perform private.err('INVALID_ARGS'); end if;
    end if;
    v_deadline:=now()+make_interval(hours=>v_hours); v_state:=jsonb_build_object('setter',uid,'prompt',v_prompt_text,'deadline',v_deadline);
    insert into public.games (id,couple_id,kind,turn_user,state,created_by) values (p_client_id,v_couple,'hunt',v_to,v_state,uid);
    v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
    perform private.notify_user(v_to,'game',v_name,v_name||' sent you a scavenger hunt',jsonb_build_object('couple_id',v_couple,'game_id',p_client_id,'kind','hunt'),'game:'||p_client_id::text);
    v_result:=jsonb_build_object('id',p_client_id,'kind','hunt');
  elsif p_kind='story' then
    perform private.require_pro(v_couple,'game_story');
    if (p_args-'line')<>'{}'::jsonb or jsonb_typeof(p_args->'line') is distinct from 'string' then perform private.err('INVALID_ARGS'); end if;
    v_initial_line:=btrim(p_args->>'line');
    if char_length(v_initial_line) not between 1 and 140 or v_initial_line~E'[\r\n]' then perform private.err('INVALID_ARGS'); end if;
    v_state:=jsonb_build_object('lines',1,'last_by',uid);
    insert into public.games (id,couple_id,kind,turn_user,state,created_by) values (p_client_id,v_couple,'story',v_to,v_state,uid);
    insert into public.game_moves (game_id,couple_id,user_id,kind,payload) values (p_client_id,v_couple,uid,'line',jsonb_build_object('text',v_initial_line));
    v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
    perform private.notify_user(v_to,'game',v_name,v_name||' started a story with you',jsonb_build_object('couple_id',v_couple,'game_id',p_client_id,'kind','story'),'game:'||p_client_id::text);
    v_result:=jsonb_build_object('id',p_client_id,'kind','story');
  end if;
  perform private.broadcast(v_couple,'game_started',jsonb_build_object('id',p_client_id,'kind',p_kind,'created_by',uid));
  return v_result;
end $$;
