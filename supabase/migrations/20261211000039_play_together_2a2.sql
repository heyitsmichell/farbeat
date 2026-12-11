-- 0039: Turn-based games, prompt catalogue, and live ladder word checks.
alter table public.games drop constraint games_kind_check;
alter table public.games add constraint games_kind_check check (kind in ('draw_guess','ladder','remember','twenty','hunt','story'));
drop index public.games_one_open_kind_uq;
create unique index games_one_open_kind_uq on public.games (couple_id,kind) where status='open' and kind in ('draw_guess','remember','twenty','hunt','story');
create table public.game_prompts (id text primary key, lang text not null default 'en', kind text not null check(kind in ('hunt','twenty')), body text not null check(char_length(body) between 1 and 120), sort int not null);
alter table public.game_prompts enable row level security;
revoke all on public.game_prompts from public,anon,authenticated;
grant select on public.game_prompts to authenticated;
grant all on public.game_prompts to service_role;
create policy game_prompts_select on public.game_prompts for select to authenticated using(true);
insert into public.game_prompts (id,lang,kind,body,sort) values
('hunt_01','en','hunt','Something yellow',1),('hunt_02','en','hunt','The view from where you are',2),('hunt_03','en','hunt','Your shoes today',3),('hunt_04','en','hunt','Something that made you smile',4),('hunt_05','en','hunt','Your lunch',5),('hunt_06','en','hunt','Something round',6),('hunt_07','en','hunt','The sky right now',7),('hunt_08','en','hunt','Something older than you',8),('hunt_09','en','hunt','Your favourite mug',9),('hunt_10','en','hunt','Something soft',10),('hunt_11','en','hunt','A plant near you',11),('hunt_12','en','hunt','Something blue',12),('hunt_13','en','hunt','Your hand holding something small',13),('hunt_14','en','hunt','A door you walked through today',14),('hunt_15','en','hunt','Something that reminds you of me',15),('hunt_16','en','hunt','A shadow',16),('hunt_17','en','hunt','Something with a number on it',17),('hunt_18','en','hunt','Your desk or table',18),('hunt_19','en','hunt','Something you''d give me',19),('hunt_20','en','hunt','Something that sounds loud',20),('hunt_21','en','hunt','A reflection',21),('hunt_22','en','hunt','The last thing you bought',22),('hunt_23','en','hunt','Something heart shaped',23),('hunt_24','en','hunt','Your view before bed',24),
('twenty_01','en','twenty','A penguin',1),('twenty_02','en','twenty','The moon',2),('twenty_03','en','twenty','A rubber duck',3),('twenty_04','en','twenty','Pizza',4),('twenty_05','en','twenty','A lighthouse',5),('twenty_06','en','twenty','A thunderstorm',6),('twenty_07','en','twenty','An umbrella',7),('twenty_08','en','twenty','A piano',8),('twenty_09','en','twenty','A cactus',9),('twenty_10','en','twenty','The Eiffel Tower',10),('twenty_11','en','twenty','A paper plane',11),('twenty_12','en','twenty','A hot air balloon',12),('twenty_13','en','twenty','A snowman',13),('twenty_14','en','twenty','A volcano',14),('twenty_15','en','twenty','A bicycle',15),('twenty_16','en','twenty','Popcorn',16),('twenty_17','en','twenty','A dragon',17),('twenty_18','en','twenty','A rainbow',18),('twenty_19','en','twenty','A teapot',19),('twenty_20','en','twenty','A treasure map',20),('twenty_21','en','twenty','A kite',21),('twenty_22','en','twenty','A whale',22),('twenty_23','en','twenty','A campfire',23),('twenty_24','en','twenty','A library',24);
create table private.word_checks (user_id uuid not null references auth.users(id) on delete cascade, day date not null, n int not null default 0, primary key(user_id,day));
alter table private.word_checks enable row level security;
revoke all on private.word_checks from public,anon,authenticated;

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

create or replace function public.game_move(p_game_id uuid, p_kind text, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_deadline timestamptz;
  uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_tz text; g public.games; v_secret jsonb;
  v_state jsonb; v_payload jsonb := coalesce(p_payload,'{}'::jsonb); v_word text; v_name text;
  v_misses int; v_hint text; v_correct boolean; v_answers jsonb; v_answered jsonb; v_scores jsonb;
  v_corr jsonb; v_both int; v_result jsonb; v_game_result jsonb; v_idx int; v_n int; v_user text; v_other uuid;
  v_text text; v_answer text; v_pending text; v_guess boolean; v_holder uuid; v_asker uuid; v_secret_text text; v_normalized text; v_secret_normalized text; v_path text; v_line_count int;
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
  elsif g.kind='twenty' then
    select data into v_secret from private.game_secrets where game_id=g.id for update;
    v_secret_text:=v_secret->>'secret'; v_holder:=(g.state->>'holder')::uuid; v_asker:=case when uid=v_holder then v_to else uid end; v_state:=g.state;
    if p_kind in ('ask','guess') then
      if uid<>g.turn_user then perform private.err('NOT_YOUR_TURN'); end if;
      if v_state->>'phase'<>'ask' or jsonb_typeof(v_payload) is distinct from 'object' or (v_payload-'text')<>'{}'::jsonb or jsonb_typeof(v_payload->'text') is distinct from 'string' then perform private.err('INVALID_MOVE'); end if;
      v_text:=btrim(v_payload->>'text');
      if (p_kind='ask' and char_length(v_text) not between 1 and 140) or (p_kind='guess' and char_length(v_text) not between 1 and 60) then perform private.err('INVALID_MOVE'); end if;
      v_payload:=jsonb_build_object('text',v_text);
      if p_kind='guess' then
        v_normalized:=regexp_replace(regexp_replace(lower(v_text),'[[:punct:]]','','g'),'[[:space:]]+',' ','g');
        v_secret_normalized:=regexp_replace(regexp_replace(lower(btrim(v_secret_text)),'[[:punct:]]','','g'),'[[:space:]]+',' ','g');
        v_normalized:=regexp_replace(v_normalized,'^(the|a|an) ',''); v_secret_normalized:=regexp_replace(v_secret_normalized,'^(the|a|an) ','');
        if v_normalized=v_secret_normalized then
          v_n:=coalesce((v_state->>'asked')::int,0)+1; v_state:=jsonb_set(v_state,'{asked}',to_jsonb(v_n));
          v_result:=jsonb_build_object('secret',v_secret_text,'won',true,'asked',v_n,'holder',v_holder,'asker',uid);
          update public.games set status='done',finished_at=now(),state=v_state,result=v_result where id=g.id;
          v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
          perform private.notify_user(v_holder,'game',v_name,v_name||' guessed it in 20 questions',jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','twenty'),'game:'||g.id::text);
        else
          v_state:=jsonb_set(jsonb_set(v_state,'{phase}','"answer"'::jsonb),'{pending}',jsonb_build_object('text',v_text,'guess',true));
          update public.games set turn_user=v_holder,state=v_state where id=g.id;
          v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
          perform private.notify_user(v_holder,'game',v_name,v_name||' has a guess',jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','twenty'),'game:'||g.id::text);
        end if;
      else
        v_state:=jsonb_set(jsonb_set(v_state,'{phase}','"answer"'::jsonb),'{pending}',jsonb_build_object('text',v_text,'guess',false));
        update public.games set turn_user=v_holder,state=v_state where id=g.id;
        v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
        perform private.notify_user(v_holder,'game',v_name,v_name||' asked: '||left(v_text,60),jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','twenty'),'game:'||g.id::text);
      end if;
      v_result:=jsonb_build_object('phase',v_state->>'phase');
    elsif p_kind='answer' then
      if uid<>v_holder or uid<>g.turn_user then perform private.err('NOT_YOUR_TURN'); end if;
      if v_state->>'phase'<>'answer' or jsonb_typeof(v_payload) is distinct from 'object' or (v_payload-'answer')<>'{}'::jsonb or jsonb_typeof(v_payload->'answer') is distinct from 'string' then perform private.err('INVALID_MOVE'); end if;
      v_answer:=v_payload->>'answer'; v_pending:=v_state->'pending'->>'text'; v_guess:=coalesce((v_state->'pending'->>'guess')::boolean,false);
      if v_answer not in ('yes','no','sort_of') or (v_guess and v_answer not in ('yes','no')) or v_pending is null then perform private.err('INVALID_MOVE'); end if;
      v_payload:=jsonb_build_object('answer',v_answer,'to',v_pending,'guess',v_guess); v_n:=coalesce((v_state->>'asked')::int,0)+1; v_state:=jsonb_set(v_state,'{asked}',to_jsonb(v_n));
      if v_guess and v_answer='yes' then
        v_result:=jsonb_build_object('secret',v_secret_text,'won',true,'asked',v_n,'holder',v_holder,'asker',v_asker);
        update public.games set status='done',finished_at=now(),state=v_state,result=v_result where id=g.id;
        v_name:=coalesce(nullif(private.display_name_of(v_holder),''),'They');
        perform private.notify_user(v_asker,'game',v_name,v_name||' answered your question',jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','twenty'),'game:'||g.id::text);
      elsif v_n>=20 then
        v_result:=jsonb_build_object('secret',v_secret_text,'won',false,'asked',v_n,'holder',v_holder,'asker',v_asker);
        update public.games set status='done',finished_at=now(),state=v_state,result=v_result where id=g.id;
        v_name:=coalesce(nullif(private.display_name_of(v_holder),''),'They');
        perform private.notify_user(v_asker,'game',v_name,v_name||' kept the secret this time',jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','twenty'),'game:'||g.id::text);
      else
        v_state:=jsonb_set(jsonb_set(v_state,'{phase}','"ask"'::jsonb),'{pending}','null'::jsonb); update public.games set turn_user=v_asker,state=v_state where id=g.id;
        v_name:=coalesce(nullif(private.display_name_of(v_holder),''),'They');
        perform private.notify_user(v_asker,'game',v_name,v_name||' answered your question',jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','twenty'),'game:'||g.id::text);
        v_result:=jsonb_build_object('waiting',true);
      end if;
    elsif p_kind='give_up' then
      if uid<>v_asker then perform private.err('NOT_YOUR_TURN'); end if;
      if jsonb_typeof(v_payload) is distinct from 'object' or v_payload<>'{}'::jsonb then perform private.err('INVALID_MOVE'); end if;
      v_n:=coalesce((v_state->>'asked')::int,0); v_result:=jsonb_build_object('secret',v_secret_text,'won',false,'asked',v_n,'holder',v_holder,'asker',v_asker,'gave_up',true);
      update public.games set status='done',finished_at=now(),state=v_state,result=v_result where id=g.id;
      v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
      perform private.notify_user(v_holder,'game',v_name,v_name||' kept the secret this time',jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','twenty'),'game:'||g.id::text); v_payload:='{}'::jsonb;
    else perform private.err('INVALID_MOVE'); end if;
  elsif g.kind='hunt' then
    v_deadline:=(g.state->>'deadline')::timestamptz;
    if now()>v_deadline then
      v_result:=jsonb_build_object('expired',true); update public.games set status='done',finished_at=now(),result=v_result where id=g.id;
      perform private.broadcast(v_couple,'game_done',jsonb_build_object('game_id',g.id,'status','done','result',v_result)); return v_result;
    end if;
    if p_kind is distinct from 'photo' and p_kind is distinct from 'skip' then perform private.err('INVALID_MOVE'); end if;
    if uid<>g.turn_user then perform private.err('NOT_YOUR_TURN'); end if;
    if jsonb_typeof(v_payload) is distinct from 'object' then perform private.err('INVALID_MOVE'); end if;
    if p_kind='photo' then
      if (v_payload-'path')<>'{}'::jsonb or jsonb_typeof(v_payload->'path') is distinct from 'string' then perform private.err('INVALID_MOVE'); end if;
      v_path:=v_payload->>'path';
      if v_path !~ ('^'||v_couple::text||'/'||uid::text||'/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic)$')
         or not exists (select 1 from storage.objects where bucket_id='memories' and name=v_path) then perform private.err('PHOTO_NOT_FOUND'); end if;
      v_result:=jsonb_build_object('photo_path',v_path,'by',uid,'prompt',g.state->>'prompt'); v_payload:=jsonb_build_object('path',v_path);
      v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
      perform private.notify_user((g.state->>'setter')::uuid,'game',v_name,v_name||' sent a photo for your hunt',jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','hunt'),'game:'||g.id::text);
    else
      if v_payload<>'{}'::jsonb then perform private.err('INVALID_MOVE'); end if; v_result:=jsonb_build_object('skipped',true); v_payload:='{}'::jsonb;
      v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
      perform private.notify_user((g.state->>'setter')::uuid,'game',v_name,v_name||' skipped your hunt',jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','hunt'),'game:'||g.id::text);
    end if;
    update public.games set status='done',finished_at=now(),result=v_result where id=g.id;
  elsif g.kind='story' then
    v_state:=g.state; v_line_count:=coalesce((v_state->>'lines')::int,0);
    if p_kind='line' then
      if uid<>g.turn_user then perform private.err('NOT_YOUR_TURN'); end if;
      if jsonb_typeof(v_payload) is distinct from 'object' or (v_payload-'text')<>'{}'::jsonb or jsonb_typeof(v_payload->'text') is distinct from 'string' then perform private.err('INVALID_MOVE'); end if;
      v_text:=btrim(v_payload->>'text'); if char_length(v_text) not between 1 and 140 or v_text~E'[\r\n]' then perform private.err('INVALID_MOVE'); end if;
      v_line_count:=v_line_count+1; v_state:=jsonb_set(jsonb_set(v_state,'{lines}',to_jsonb(v_line_count)),'{last_by}',to_jsonb(uid)); v_payload:=jsonb_build_object('text',v_text);
      if v_line_count>=20 then v_result:=jsonb_build_object('lines',20,'ended_by',null); update public.games set status='done',finished_at=now(),state=v_state,result=v_result where id=g.id;
      else update public.games set turn_user=v_to,state=v_state where id=g.id; end if;
      v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
      perform private.notify_user(v_to,'game',v_name,case when v_line_count>=20 then v_name||' finished your story' else v_name||' added a line to your story' end,jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','story'),'game:'||g.id::text);
    elsif p_kind='end' then
      if jsonb_typeof(v_payload) is distinct from 'object' or v_payload<>'{}'::jsonb then perform private.err('INVALID_MOVE'); end if;
      if v_line_count<2 then perform private.err('INVALID_MOVE'); end if; v_result:=jsonb_build_object('lines',v_line_count,'ended_by',uid);
      update public.games set status='done',finished_at=now(),state=v_state,result=v_result where id=g.id; v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
      perform private.notify_user(v_to,'game',v_name,v_name||' finished your story',jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','story'),'game:'||g.id::text);
    else perform private.err('INVALID_MOVE'); end if;
  else perform private.err('INVALID_MOVE'); end if;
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

create or replace function public.keep_hunt_photo(p_game_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; g public.games; v_memory uuid; v_result jsonb;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple into v_couple from private.require_pair(uid);
  select * into g from public.games where id=p_game_id and couple_id=v_couple for update;
  if not found then perform private.err('GAME_NOT_FOUND'); end if;
  if g.kind<>'hunt' or g.status<>'done' or not(g.result?'photo_path') then perform private.err('INVALID_MOVE'); end if;
  perform private.require_pro(v_couple,'game_hunt');
  if g.result?'kept_memory_id' then return (g.result->>'kept_memory_id')::uuid; end if;
  insert into public.memories(couple_id,user_id,kind,storage_path,caption) values(v_couple,uid,'photo',g.result->>'photo_path',g.result->>'prompt') returning id into v_memory;
  v_result:=jsonb_set(g.result,'{kept_memory_id}',to_jsonb(v_memory),true); update public.games set result=v_result where id=g.id;
  return v_memory;
end $$;

create or replace function public.get_stories(p_limit int default 50)
returns table(id uuid,created_at timestamptz,finished_at timestamptz,lines int,first_line text)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid());
begin
 if uid is null then perform private.err('UNAUTHENTICATED'); end if;
 if not exists(select 1 from private.get_my_active_couple_ids()) and not exists(select 1 from private.get_my_archived_couple_ids()) then perform private.err('NOT_PAIRED'); end if;
 return query select g.id,g.created_at,g.finished_at,(g.result->>'lines')::int,
   (select m.payload->>'text' from public.game_moves m where m.game_id=g.id and m.kind='line' order by m.created_at asc limit 1)
   from public.games g where g.kind='story' and g.status='done'
   and (g.couple_id in(select private.get_my_active_couple_ids()) or (g.couple_id in(select private.get_my_archived_couple_ids()) and g.created_by=uid))
   order by g.finished_at desc limit greatest(1,least(coalesce(p_limit,50),100));
end $$;

create or replace function public.twenty_secret(p_game_id uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_secret text;
begin
 if uid is null then perform private.err('UNAUTHENTICATED'); end if;
 select o_couple into v_couple from private.require_pair(uid);
 if not exists(select 1 from public.games where id=p_game_id and couple_id=v_couple and kind='twenty' and status='open' and (state->>'holder')::uuid=uid) then perform private.err('GAME_NOT_FOUND'); end if;
 select data->>'secret' into v_secret from private.game_secrets where game_id=p_game_id;
 if v_secret is null then perform private.err('GAME_NOT_FOUND'); end if; return v_secret;
end $$;

create or replace function public.ladder_check_word(p_word text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid:=(select auth.uid()); v_couple uuid; v_tz text; v_day date; v_n int;
begin
 if uid is null then perform private.err('UNAUTHENTICATED'); end if;
 select o_couple into v_couple from private.require_pair(uid);
 select timezone into v_tz from public.profiles where id=uid; v_day:=(now() at time zone coalesce(v_tz,'UTC'))::date;
 insert into private.word_checks as wc(user_id,day,n) values(uid,v_day,1) on conflict(user_id,day) do update set n=wc.n+1 returning n into v_n;
 if v_n>300 then perform private.err('RATE_LIMITED'); end if;
 return exists(select 1 from private.dictionary where lang='en' and word=lower(btrim(p_word)));
end $$;

revoke all on function public.keep_hunt_photo(uuid),public.get_stories(int),public.twenty_secret(uuid),public.ladder_check_word(text) from public,anon;
grant execute on function public.keep_hunt_photo(uuid),public.get_stories(int),public.twenty_secret(uuid),public.ladder_check_word(text) to authenticated;
revoke all on function public.start_game(uuid,text,jsonb),public.game_move(uuid,text,jsonb),public.get_games(int) from public,anon;
grant execute on function public.start_game(uuid,text,jsonb),public.game_move(uuid,text,jsonb),public.get_games(int) to authenticated;

-- QA-P2-30: slurs and vulgar inflections that the 0038 filter missed (it only had base forms).
-- Removing them changes no puzzle's shortest path and no start or goal word (checked 2026-12-11).
delete from private.dictionary where lang = 'en' and word in ('abo','abos','booby','chink','damns','darky','dicky','dyked','dykey','fucks','gyp','gyps','gypsy','hebe','hebes','hells','jews','jisms','lez','lezzy','nazis','poons','porns','porny','shags','shat','smuts','spaz','spick','squaw','wop','wops','yid','yids');
