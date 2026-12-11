-- 0037: Randomize Remember us? answer positions and retain both partners' picks after completion.
create or replace function public.start_game(p_client_id uuid, p_kind text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_tz text; v_anchor_tz text; v_month date; v_current_month date; v_game public.games;
  v_choices jsonb; v_secret jsonb; v_state jsonb; v_result jsonb; v_name text;
  v_counts jsonb; v_items jsonb; v_questions jsonb := '[]'::jsonb; v_answers jsonb := '[]'::jsonb;
  v_item jsonb; v_opts jsonb; v_ans int; v_prompt text; v_i int := 0; v_total int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_client_id is null then perform private.err('INVALID_ARGS'); end if;
  if p_kind is null or p_kind not in ('draw_guess','remember') then perform private.err('INVALID_KIND'); end if;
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
    return jsonb_build_object('id',p_client_id,'kind',p_kind,'questions',v_game.state->'questions');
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
  else
    perform private.require_pro(v_couple,'game_remember');
    select anchor_timezone into v_anchor_tz from public.couples where id=v_couple;
    select jsonb_build_object(
      'songs',(select count(*) from public.songs where couple_id=v_couple and nullif(btrim(title),'') is not null),
      'memories',(select count(*) from public.memories where couple_id=v_couple and nullif(btrim(caption),'') is not null),
      'letters',(select count(*) from public.letters where couple_id=v_couple and nullif(btrim(title),'') is not null),
      'doodles',(select count(*) from public.doodles where couple_id=v_couple and nullif(btrim(caption),'') is not null)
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
              from public.memories where couple_id=v_couple and nullif(btrim(caption),'') is not null
            union all
            select 'letter',btrim(title),date_trunc('month',created_at at time zone v_anchor_tz)::date
              from public.letters where couple_id=v_couple and nullif(btrim(title),'') is not null
            union all
            select 'doodle',btrim(caption),date_trunc('month',created_at at time zone v_anchor_tz)::date
              from public.doodles where couple_id=v_couple and nullif(btrim(caption),'') is not null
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
  end if;
  perform private.broadcast(v_couple,'game_started',jsonb_build_object('id',p_client_id,'kind',p_kind,'created_by',uid));
  return v_result;
end $$;

create or replace function public.game_move(p_game_id uuid, p_kind text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_tz text; g public.games; v_secret jsonb;
  v_state jsonb; v_payload jsonb := coalesce(p_payload,'{}'::jsonb); v_word text; v_name text;
  v_misses int; v_hint text; v_correct boolean; v_answers jsonb; v_answered jsonb; v_scores jsonb;
  v_corr jsonb; v_both int; v_result jsonb; v_game_result jsonb; v_idx int; v_n int; v_user text; v_other uuid;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  select * into g from public.games where id=p_game_id and couple_id=v_couple for update;
  if not found or g.status='cancelled' then perform private.err('GAME_NOT_FOUND'); end if;
  if g.status='done' then perform private.err('GAME_OVER'); end if;
  select timezone into v_tz from public.profiles where id=uid;
  if (select count(*) from public.game_moves where user_id=uid
      and (created_at at time zone coalesce(v_tz,'UTC'))::date=(now() at time zone coalesce(v_tz,'UTC'))::date) >= 60 then
    perform private.err('RATE_LIMITED');
  end if;
  if g.kind='draw_guess' then
    select data into v_secret from private.game_secrets where game_id=g.id for update;
    v_state:=g.state;
    if p_kind='pick' then
      if uid<>g.turn_user then perform private.err('NOT_YOUR_TURN'); end if;
      if v_state->>'phase'<>'pick' or jsonb_typeof(v_payload->'index') is distinct from 'number'
         or (v_payload->>'index') !~ '^[0-2]$' then perform private.err('INVALID_MOVE'); end if;
      v_idx:=(v_payload->>'index')::int;
      v_payload:=jsonb_build_object('index',v_idx);
      v_word:=v_secret->'choices'->v_idx->>'word';
      v_state:=jsonb_set(jsonb_set(v_state,'{phase}','"draw"'::jsonb),'{length}',to_jsonb(char_length(v_word)));
      v_secret:=jsonb_set(v_secret,'{word}',to_jsonb(v_word));
      update private.game_secrets set data=v_secret where game_id=g.id;
    elsif p_kind='draw' then
      if uid<>g.turn_user then perform private.err('NOT_YOUR_TURN'); end if;
      if v_state->>'phase'<>'draw' then perform private.err('INVALID_MOVE'); end if;
      if jsonb_typeof(v_payload->'strokes') is distinct from 'array' then perform private.err('INVALID_MOVE'); end if;
      if jsonb_array_length(v_payload->'strokes') not between 1 and 200
         or octet_length(v_payload::text)>262144 then perform private.err('INVALID_MOVE'); end if;
      if not private.valid_game_drawing(v_payload) then
        perform private.err('INVALID_MOVE');
      end if;
      v_state:=jsonb_set(v_state,'{phase}','"guess"'::jsonb);
      update public.games set turn_user=v_to,state=v_state where id=g.id;
      v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
      perform private.notify_user(v_to,'game',v_name,v_name || ' drew something for you',
        jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind',p_kind),'game:' || g.id::text);
    elsif p_kind in ('guess','give_up') then
      if uid<>g.turn_user then perform private.err('NOT_YOUR_TURN'); end if;
      if v_state->>'phase'<>'guess' then perform private.err('INVALID_MOVE'); end if;
      v_word:=v_secret->>'word';
      if p_kind='give_up' then
        v_result:=jsonb_build_object('word',v_word,'guesses',null,'gave_up',true);
        update public.games set status='done',finished_at=now(),result=v_result,state=v_state where id=g.id;
        v_state:=v_state;
      else
        if jsonb_typeof(v_payload->'text') is distinct from 'string'
           or char_length(btrim(v_payload->>'text')) not between 1 and 40 then perform private.err('INVALID_MOVE'); end if;
        v_correct:=lower(btrim(v_payload->>'text'))=lower(v_word);
        v_misses:=coalesce((v_state->>'misses')::int,0);
        if v_correct then
          v_result:=jsonb_build_object('word',v_word,'guesses',v_misses+1,'drawer',g.created_by,'guesser',uid);
          update public.games set status='done',finished_at=now(),result=v_result,state=v_state where id=g.id;
        else
          v_misses:=v_misses+1;
          v_state:=jsonb_set(v_state,'{misses}',to_jsonb(v_misses));
          if v_misses%3=0 then
            v_hint:=left(v_word,least(char_length(v_word)-1,(v_misses/3)));
            v_state:=jsonb_set(v_state,'{hint}',to_jsonb(v_hint));
          end if;
          update public.games set state=v_state where id=g.id;
        end if;
      end if;
      v_other:=g.created_by;
      if v_correct then
        v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
        perform private.notify_user(v_other,'game',v_name,v_name || ' got it in ' || (v_misses+1)::text || ' guesses',
          jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind',p_kind),'game:' || g.id::text);
      end if;
    else
      perform private.err('INVALID_MOVE');
    end if;
    if p_kind='guess' and not v_correct then
      v_payload:=jsonb_build_object('text',btrim(v_payload->>'text'));
      v_result:=jsonb_build_object('correct',false,'misses',v_misses,'hint',v_state->>'hint');
    elsif p_kind='guess' then
      v_payload:=jsonb_build_object('text',btrim(v_payload->>'text'));
      v_result:=jsonb_build_object('correct',true,'word',v_word,'guesses',v_misses+1);
    elsif p_kind='give_up' then
      v_payload:='{}'::jsonb;
      v_result:=jsonb_build_object('gave_up',true);
    else
      v_result:=jsonb_build_object('phase',v_state->>'phase');
    end if;
  elsif g.kind='remember' then
    if p_kind is distinct from 'answer' then perform private.err('INVALID_MOVE'); end if;
    if jsonb_typeof(v_payload) is distinct from 'object' then perform private.err('INVALID_MOVE'); end if;
    if (v_payload - 'answers') <> '{}'::jsonb then perform private.err('INVALID_MOVE'); end if;
    if jsonb_typeof(v_payload->'answers') is distinct from 'array' then perform private.err('INVALID_MOVE'); end if;
    if jsonb_array_length(v_payload->'answers')<>5 then perform private.err('INVALID_MOVE'); end if;
    select data into v_secret from private.game_secrets where game_id=g.id for update;
    v_answered:=coalesce(g.state->'answered','[]'::jsonb);
    if v_answered @> jsonb_build_array(uid::text) then perform private.err('ALREADY_SUBMITTED'); end if;
    v_answers:='[]'::jsonb;
    for v_idx in 0..4 loop
      if jsonb_typeof(v_payload->'answers'->v_idx) is distinct from 'number' then perform private.err('INVALID_MOVE'); end if;
      if (v_payload->'answers'->>v_idx)::numeric <> trunc((v_payload->'answers'->>v_idx)::numeric)
         or (v_payload->'answers'->>v_idx)::numeric < 0
         or (v_payload->'answers'->>v_idx)::numeric >= jsonb_array_length(g.state->'questions'->v_idx->'options') then
        perform private.err('INVALID_MOVE');
      end if;
      v_answers:=v_answers||to_jsonb((v_payload->'answers'->>v_idx)::numeric::int);
    end loop;
    v_secret:=jsonb_set(v_secret,'{submissions}',
      coalesce(v_secret->'submissions','{}'::jsonb)||jsonb_build_object(uid::text,v_answers),true);
    update private.game_secrets set data=v_secret where game_id=g.id;
    v_answered:=v_answered||jsonb_build_array(uid::text);
    v_state:=jsonb_set(g.state,'{answered}',v_answered);
    update public.games set state=v_state where id=g.id;
    if jsonb_array_length(v_answered)=2 then
      v_corr:=v_secret->'answers';
      select jsonb_build_object(
        (v_answered->>0), (select count(*) from generate_series(0,4) i where (v_secret->'submissions'->(v_answered->>0)->>i)::numeric::int=(v_corr->>i)::numeric::int),
        (v_answered->>1), (select count(*) from generate_series(0,4) i where (v_secret->'submissions'->(v_answered->>1)->>i)::numeric::int=(v_corr->>i)::numeric::int)
      ) into v_scores;
      select count(*) into v_both from generate_series(0,4) i
        where (v_secret->'submissions'->(v_answered->>0)->>i)::numeric::int=(v_corr->>i)::numeric::int
          and (v_secret->'submissions'->(v_answered->>1)->>i)::numeric::int=(v_corr->>i)::numeric::int;
      v_result:=jsonb_build_object('correct',v_corr,'scores',v_scores,'both_right',v_both,'picks',v_secret->'submissions');
      update public.games set status='done',finished_at=now(),result=v_result where id=g.id;
      v_name:=coalesce(nullif(private.display_name_of((v_answered->>0)::uuid),''),'They');
      perform private.notify_user((v_answered->>0)::uuid,'game',v_name,'You both finished Remember us?',
        jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','answer'),'game:' || g.id::text);
    else
      v_result:=jsonb_build_object('waiting',true);
    end if;
    v_payload:='{}'::jsonb;
  else
    perform private.err('INVALID_MOVE');
  end if;
  insert into public.game_moves (game_id,couple_id,user_id,kind,payload) values (g.id,v_couple,uid,p_kind,v_payload);
  update public.games set state=v_state where id=g.id and status='open';
  select state into v_state from public.games where id=g.id;
  perform private.broadcast(v_couple,'game_move',jsonb_build_object('game_id',g.id,'kind',p_kind,'user_id',uid,'payload',v_payload,'state',v_state));
  if exists (select 1 from public.games where id=g.id and status='done') then
    select result into v_game_result from public.games where id=g.id;
    perform private.broadcast(v_couple,'game_done',jsonb_build_object('game_id',g.id,'status','done','result',v_game_result));
  end if;
  return v_result;
end $$;

-- After an unpair, a Remember us? row holds the partner's picks, so archived readers
-- get it only through get_games (which strips them); other archived rows stay readable (ADR-023).
drop policy if exists games_select on public.games;
create policy games_select on public.games for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
    or (couple_id in (select private.get_my_archived_couple_ids()) and created_by = (select auth.uid())
        and kind <> 'remember'));
create or replace function public.get_games(p_limit int default 30)
returns setof public.games language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); g public.games; v_result jsonb;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if not exists (select 1 from private.get_my_active_couple_ids())
     and not exists (select 1 from private.get_my_archived_couple_ids()) then
    perform private.err('NOT_PAIRED');
  end if;
  for g in
    select game_row.* from public.games game_row
     where (game_row.couple_id in (select private.get_my_active_couple_ids())
        or (game_row.couple_id in (select private.get_my_archived_couple_ids()) and game_row.created_by=uid))
     order by game_row.created_at desc limit greatest(1,least(coalesce(p_limit,30),100))
  loop
    if g.couple_id in (select private.get_my_archived_couple_ids())
       and g.created_by=uid and g.kind='remember' and g.result ? 'picks' then
      v_result:=jsonb_set(g.result,'{picks}',jsonb_build_object(uid::text,(g.result->'picks'->(uid::text))),true);
      return query select (jsonb_populate_record(g,jsonb_build_object('result',v_result))).*;
    else
      return next g;
    end if;
  end loop;
  return;
end $$;

revoke all on function private.live_draw_open(uuid), private.valid_game_drawing(jsonb),
  public.start_game(uuid,text,jsonb), public.game_move(uuid,text,jsonb),
  public.cancel_game(uuid), public.get_games(int), public.game_tally(date), public.ladder_today(), public.ladder_submit(text[]),
  public.pick_forfeit(uuid,text,text) from public, anon;
grant execute on function private.live_draw_open(uuid) to authenticated;
grant execute on function public.start_game(uuid,text,jsonb), public.game_move(uuid,text,jsonb), public.cancel_game(uuid),
  public.get_games(int), public.game_tally(date), public.ladder_today(), public.ladder_submit(text[]),
  public.pick_forfeit(uuid,text,text) to authenticated;
