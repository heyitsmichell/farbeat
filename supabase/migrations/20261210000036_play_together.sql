-- Play together release 2a-1.

alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check
  check (kind in ('vibe','vibe_urgent','prompt_answered','date_match','memory_added','digest',
                  'entitlement_refresh','visit_live_activity',
                  'tap','heartbeat','tuck_in','letter_sent','letter_opened','weather_updated',
                  'hug','touch','game_round',
                  'voice','call_proposal','doodle','ritual',
                  'trial_reminder',
                  'song','focus','draw','game'));

create or replace function private.notify_category(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'tap' then 'hearts' when 'heartbeat' then 'hearts' when 'hug' then 'hearts' when 'touch' then 'hearts'
    when 'tuck_in' then 'hearts' when 'letter_sent' then 'hearts' when 'letter_opened' then 'hearts'
    when 'prompt_answered' then 'prompt'
    when 'voice' then 'voice'
    when 'doodle' then 'doodles' when 'memory_added' then 'doodles' when 'song' then 'doodles' when 'draw' then 'doodles'
    when 'vibe' then 'call' when 'vibe_urgent' then 'call' when 'call_proposal' then 'call'
    when 'visit_live_activity' then 'visit'
    when 'ritual' then 'rituals' when 'game_round' then 'rituals' when 'date_match' then 'rituals' when 'focus' then 'rituals'
    when 'game' then 'games'
    when 'digest' then 'digest'
    else null
  end
$$;

create table public.games (
  id uuid primary key,
  couple_id uuid not null references public.couples (id) on delete cascade,
  kind text not null check (kind in ('draw_guess','ladder','remember')),
  status text not null default 'open' check (status in ('open','done','cancelled')),
  turn_user uuid references auth.users (id) on delete set null,
  state jsonb not null default '{}'::jsonb,
  result jsonb,
  created_by uuid not null references auth.users (id) on delete cascade,
  ladder_day date,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  check ((kind = 'ladder') = (ladder_day is not null))
);
create index games_couple_idx on public.games (couple_id, created_at desc);
create unique index games_ladder_day_uq on public.games (couple_id, ladder_day) where kind = 'ladder';
create unique index games_one_open_kind_uq on public.games (couple_id, kind)
  where status = 'open' and kind in ('draw_guess','remember');

create table public.game_moves (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  couple_id uuid not null references public.couples (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index game_moves_game_idx on public.game_moves (game_id, created_at);
create index game_moves_user_idx on public.game_moves (user_id, created_at desc);
create trigger game_moves_touch_day after insert on public.game_moves
  for each row execute function private.trg_touch_day();

create table private.game_secrets (
  game_id uuid primary key references public.games (id) on delete cascade,
  data jsonb not null
);

create table public.game_words (
  id uuid primary key default gen_random_uuid(),
  word text not null,
  level text not null check (level in ('easy','medium','hard')),
  lang text not null default 'en',
  unique (lang, word)
);

create table public.ladder_puzzles (
  lang text not null default 'en',
  day date not null,
  num int not null,
  start_word text not null,
  end_word text not null,
  min_steps int not null,
  primary key (lang, day)
);

create table public.forfeit_cards (
  id text primary key,
  title text not null,
  body text not null,
  route text not null,
  lang text not null default 'en',
  sort int not null default 0
);

create table private.dictionary (
  lang text not null,
  word text not null,
  primary key (lang, word)
);

revoke all on public.games, public.game_moves, public.game_words, public.ladder_puzzles, public.forfeit_cards
  from anon, authenticated;
grant select on public.games, public.game_moves, public.game_words, public.ladder_puzzles, public.forfeit_cards
  to authenticated;
grant all on public.games, public.game_moves, public.game_words, public.ladder_puzzles, public.forfeit_cards
  to service_role;
revoke all on private.game_secrets, private.dictionary from public, anon, authenticated;
alter table public.games enable row level security;
alter table public.game_moves enable row level security;
alter table private.game_secrets enable row level security;
alter table public.game_words enable row level security;
alter table public.ladder_puzzles enable row level security;
alter table public.forfeit_cards enable row level security;
alter table private.dictionary enable row level security;

create policy games_select on public.games for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
    or (couple_id in (select private.get_my_archived_couple_ids()) and created_by = (select auth.uid())));
create policy game_moves_select on public.game_moves for select to authenticated
  using (couple_id in (select private.get_my_active_couple_ids())
    or (couple_id in (select private.get_my_archived_couple_ids()) and user_id = (select auth.uid())));
create policy game_words_select on public.game_words for select to authenticated using (true);
create policy ladder_puzzles_select on public.ladder_puzzles for select to authenticated
  using (exists (select 1 from public.couples c where c.id = private.get_my_couple_id()
    and ladder_puzzles.day <= (now() at time zone c.anchor_timezone)::date));
create policy forfeit_cards_select on public.forfeit_cards for select to authenticated using (true);

insert into public.game_words (word, level, lang) values
  ('cat','easy','en'),('dog','easy','en'),('sun','easy','en'),('cup','easy','en'),('hat','easy','en'),
  ('bed','easy','en'),('car','easy','en'),('bus','easy','en'),('box','easy','en'),('egg','easy','en'),
  ('key','easy','en'),('map','easy','en'),('pen','easy','en'),('pig','easy','en'),('cow','easy','en'),
  ('fish','easy','en'),('bird','easy','en'),('tree','easy','en'),('star','easy','en'),('moon','easy','en'),
  ('cake','easy','en'),('ball','easy','en'),('shoe','easy','en'),('book','easy','en'),('boat','easy','en'),
  ('apple','easy','en'),('house','easy','en'),('chair','easy','en'),('spoon','easy','en'),('train','easy','en'),
  ('rabbit','medium','en'),('turtle','medium','en'),('guitar','medium','en'),('camera','medium','en'),('ladder','medium','en'),
  ('pillow','medium','en'),('basket','medium','en'),('candle','medium','en'),('bridge','medium','en'),('flower','medium','en'),
  ('castle','medium','en'),('pencil','medium','en'),('button','medium','en'),('window','medium','en'),('bottle','medium','en'),
  ('orange','medium','en'),('suitcase','medium','en'),('blanket','medium','en'),('rainbow','medium','en'),('kitchen','medium','en'),
  ('puzzle','medium','en'),('helmet','medium','en'),('rocket','medium','en'),('monkey','medium','en'),('dragon','medium','en'),
  ('sweater','medium','en'),('giraffe','medium','en'),('pumpkin','medium','en'),('lantern','medium','en'),('compass','medium','en'),
  ('elephant','hard','en'),('butterfly','hard','en'),('helicopter','hard','en'),('watermelon','hard','en'),('telescope','hard','en'),
  ('pineapple','hard','en'),('octopus','hard','en'),('scarecrow','hard','en'),('snowflake','hard','en'),('saxophone','hard','en'),
  ('dinosaur','hard','en'),('seahorse','hard','en'),('fireplace','hard','en'),('toothbrush','hard','en'),('spaceship','hard','en'),
  ('lighthouse','hard','en'),('volcano','hard','en'),('windmill','hard','en'),('snowman','hard','en'),('trombone','hard','en'),
  ('typewriter','hard','en'),('parachute','hard','en'),('trampoline','hard','en'),('caterpillar','hard','en'),('submarine','hard','en'),
  ('binoculars','hard','en'),('chandelier','hard','en'),('wheelbarrow','hard','en'),('skateboard','hard','en'),('thermometer','hard','en')
on conflict (lang, word) do nothing;

insert into public.forfeit_cards (id, title, body, route, lang, sort) values
  ('sing_voice','Sing a voice note','Send them a short voice note with a song just for them.','/voice','en',1),
  ('plan_date','Plan a date','Pick a date idea and send it to your person.','/our-dates','en',2),
  ('write_letter','Write a letter','Write them a little note they can keep.','/letters/compose','en',3),
  ('send_song','Send a song','Choose a song that makes you think of them.','/song-send','en',4)
on conflict (id) do nothing;

create or replace function private.live_draw_open(p_couple uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_couple = (select private.get_my_couple_id())
     and exists (select 1 from public.draw_sessions
                  where couple_id = p_couple and started_at > now() - interval '2 hours')
$$;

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
        select (v_month-make_interval(months=>n::int))::date month_start
          from generate_series(1,3) n
         where n<=3-(select count(*) from other_months)
           and not exists (select 1 from other_months o where o.month_start=(v_month-make_interval(months=>n::int))::date)
      ), choices as (
        select v_month month_start,true correct
        union all select month_start,false from other_months
        union all select month_start,false from fallback_months
      ), ranked as (
        select month_start,correct,row_number() over (order by month_start)-1 idx from choices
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

create or replace function private.valid_game_drawing(p jsonb)
returns boolean language plpgsql immutable security definer set search_path = '' as $$
declare
  s jsonb; pt jsonb; v_points jsonb; v_strokes jsonb := '[]'::jsonb; v_norm jsonb;
begin
  if p is null or jsonb_typeof(p)<>'object' or (p - 'strokes' - 'fills')<>'{}'::jsonb then return false; end if;
  if jsonb_typeof(p->'strokes') is distinct from 'array' then return false; end if;
  if p ? 'fills' and jsonb_typeof(p->'fills') is distinct from 'array' then return false; end if;
  for s in select value from jsonb_array_elements(p->'strokes') loop
    if jsonb_typeof(s->'points') is distinct from 'array' then return false; end if;
    v_points:='[]'::jsonb;
    for pt in select value from jsonb_array_elements(s->'points') loop
      if jsonb_typeof(pt)<>'array' or jsonb_array_length(pt) not between 2 and 3
         or jsonb_typeof(pt->0) is distinct from 'number' or jsonb_typeof(pt->1) is distinct from 'number'
         or (jsonb_array_length(pt)=3 and jsonb_typeof(pt->2) is distinct from 'number') then return false; end if;
      v_points:=v_points||jsonb_build_array(jsonb_build_array(pt->0,pt->1));
    end loop;
    v_strokes:=v_strokes||jsonb_build_array(jsonb_set(s,'{points}',v_points));
  end loop;
  v_norm:=jsonb_build_object('strokes',v_strokes,'fills',coalesce(p->'fills','[]'::jsonb));
  return private.valid_doodle_svg(v_norm);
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
    if p_kind<>'answer' then perform private.err('INVALID_MOVE'); end if;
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
      v_result:=jsonb_build_object('correct',v_corr,'scores',v_scores,'both_right',v_both);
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

create or replace function public.cancel_game(p_game_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; g public.games;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple into v_couple from private.require_pair(uid);
    select * into g from public.games where id=p_game_id and couple_id=v_couple for update;
  if not found or g.couple_id<>v_couple or g.status='cancelled' then perform private.err('GAME_NOT_FOUND'); end if;
  if g.kind='ladder' then perform private.err('INVALID_KIND'); end if;
  if g.status='done' then perform private.err('GAME_OVER'); end if;
  update public.games set status='cancelled',finished_at=now() where id=g.id;
  perform private.broadcast(v_couple,'game_done',jsonb_build_object('game_id',g.id,'status','cancelled'));
end $$;

create or replace function public.get_games(p_limit int default 30)
returns setof public.games language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  if not exists (select 1 from private.get_my_active_couple_ids())
     and not exists (select 1 from private.get_my_archived_couple_ids()) then
    perform private.err('NOT_PAIRED');
  end if;
  return query select g.* from public.games g
   where (g.couple_id in (select private.get_my_active_couple_ids())
      or (g.couple_id in (select private.get_my_archived_couple_ids()) and g.created_by=uid))
    order by g.created_at desc limit greatest(1,least(coalesce(p_limit,30),100));
end $$;

create or replace function public.game_tally(p_month date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_tz text; v_month date; v_draws int; v_wins jsonb; v_ties int;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple into v_couple from private.require_pair(uid);
  select anchor_timezone into v_tz from public.couples where id=v_couple;
  v_month:=date_trunc('month',coalesce(p_month,(now() at time zone v_tz)::date))::date;
  select count(*) into v_draws from public.games g
   where g.couple_id=v_couple and g.kind='draw_guess' and g.status='done'
     and not coalesce((g.result->>'gave_up')::boolean,false)
     and date_trunc('month',g.created_at at time zone v_tz)::date=v_month;
  select coalesce(jsonb_object_agg(winner,n),'{}'::jsonb) into v_wins from (
    select result->>'winner' winner,count(*) n from public.games
     where couple_id=v_couple and kind='ladder' and status='done' and result->>'winner' is not null
       and date_trunc('month',created_at at time zone v_tz)::date=v_month group by result->>'winner'
  ) x;
  select count(*) into v_ties from public.games where couple_id=v_couple and kind='ladder' and status='done'
    and result->>'winner' is null and date_trunc('month',created_at at time zone v_tz)::date=v_month;
  return jsonb_build_object('month',to_char(v_month,'YYYY-MM'),'team_draws',v_draws,'ladder_wins',v_wins,'ladder_ties',v_ties);
end $$;

create or replace function public.ladder_today()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_day date; p public.ladder_puzzles; g public.games; s jsonb; v_mine jsonb; v_done boolean; v_result jsonb;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  select (now() at time zone anchor_timezone)::date into v_day from public.couples where id=v_couple;
  select * into p from public.ladder_puzzles where lang='en' and day=v_day;
  if not found then perform private.err('NO_PUZZLE_TODAY'); end if;
  select * into g from public.games where couple_id=v_couple and kind='ladder' and ladder_day=v_day;
  if found then
    select data into s from private.game_secrets where game_id=g.id;
    if s->'steps' ? uid::text then v_mine:=jsonb_build_object('steps',jsonb_array_length(s->'steps'->uid::text)-1); end if;
    v_done:=coalesce(g.state->'done' @> jsonb_build_array(v_to::text),false);
    if g.status='done' then v_result:=g.result; end if;
  end if;
  return jsonb_build_object('day',v_day,'num',p.num,'start_word',p.start_word,'end_word',p.end_word,
    'min_steps',p.min_steps,'mine',v_mine,'partner_done',v_done,'result',v_result);
end $$;

create or replace function public.ladder_submit(p_steps text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; v_day date; p public.ladder_puzzles; g public.games;
  v_steps text[]; v_i int; v_bad int; v_secret jsonb; v_state jsonb; v_done jsonb; v_result jsonb; v_counts jsonb;
  v_winner uuid; v_name text; v_tz text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  select (now() at time zone anchor_timezone)::date,anchor_timezone into v_day,v_tz from public.couples where id=v_couple;
  select * into p from public.ladder_puzzles where lang='en' and day=v_day;
  if not found then perform private.err('NO_PUZZLE_TODAY'); end if;
  perform pg_advisory_xact_lock(hashtextextended('ladder:'||v_couple::text||':'||v_day::text,0));
  if p_steps is null or cardinality(p_steps) not between 2 and 20 then perform private.err('INVALID_STEPS'); end if;
  if array_ndims(p_steps) <> 1 then perform private.err('INVALID_STEPS'); end if;
  if array_position(p_steps,null) is not null then perform private.err('INVALID_STEPS'); end if;
  v_steps:=array(select lower(btrim(x)) from unnest(p_steps) with ordinality u(x,n) order by n);
  if v_steps[1]<>lower(p.start_word) then raise exception using errcode='P0001',message='INVALID_STEPS',detail='0'; end if;
  if v_steps[cardinality(v_steps)]<>lower(p.end_word) then
    raise exception using errcode='P0001',message='INVALID_STEPS',detail=(cardinality(v_steps)-1)::text;
  end if;
  for v_i in 1..cardinality(v_steps) loop
    if char_length(v_steps[v_i])<>char_length(p.start_word) then
      raise exception using errcode='P0001',message='INVALID_STEPS',detail=(v_i-1)::text;
    end if;
    if v_i>1 then
      if (select count(*) from generate_series(1,char_length(v_steps[v_i])) n
          where substr(v_steps[v_i-1],n,1)<>substr(v_steps[v_i],n,1))<>1 then
        raise exception using errcode='P0001',message='INVALID_STEPS',detail=(v_i-1)::text;
      end if;
      if v_i<cardinality(v_steps) and not exists(select 1 from private.dictionary where lang='en' and word=v_steps[v_i]) then
        raise exception using errcode='P0001',message='INVALID_STEPS',detail=(v_i-1)::text;
      end if;
    end if;
  end loop;
  if (select count(*) from public.game_moves where user_id=uid
      and (created_at at time zone coalesce((select timezone from public.profiles where id=uid),'UTC'))::date=
          (now() at time zone coalesce((select timezone from public.profiles where id=uid),'UTC'))::date)>=60 then
    perform private.err('RATE_LIMITED');
  end if;
  select * into g from public.games where couple_id=v_couple and kind='ladder' and ladder_day=v_day for update;
  if found then
    select data into v_secret from private.game_secrets where game_id=g.id for update;
    if v_secret->'steps' ? uid::text then perform private.err('ALREADY_SUBMITTED'); end if;
  else
    insert into public.games (id,couple_id,kind,status,turn_user,state,created_by,ladder_day)
      values (gen_random_uuid(),v_couple,'ladder','open',null,'{"done":[]}'::jsonb,uid,v_day) returning * into g;
    v_secret:='{}'::jsonb;
  end if;
  v_secret:=jsonb_set(v_secret,'{steps}',coalesce(v_secret->'steps','{}'::jsonb)||jsonb_build_object(uid::text,to_jsonb(v_steps)),true);
  insert into private.game_secrets (game_id,data) values (g.id,v_secret)
    on conflict (game_id) do update set data=excluded.data;
  v_done:=coalesce(g.state->'done','[]'::jsonb)||jsonb_build_array(uid::text);
  v_state:=jsonb_build_object('done',v_done);
  update public.games set state=v_state where id=g.id;
  insert into public.game_moves (game_id,couple_id,user_id,kind,payload) values (g.id,v_couple,uid,'ladder_submit','{}'::jsonb);
  if jsonb_array_length(v_done)=1 then
    v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
    perform private.notify_user(v_to,'game',v_name,v_name || ' solved today''s ladder',
      jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','ladder'),'game:'||g.id::text);
    perform private.broadcast(v_couple,'game_move',jsonb_build_object('game_id',g.id,'kind','ladder_submit','user_id',uid,'payload','{}'::jsonb,'state',v_state));
    return jsonb_build_object('waiting',true,'game_id',g.id);
  end if;
  select jsonb_build_object(
    (v_done->>0),jsonb_array_length(v_secret->'steps'->(v_done->>0))-1,
    (v_done->>1),jsonb_array_length(v_secret->'steps'->(v_done->>1))-1) into v_counts;
  if (v_counts->>(v_done->>0))::int < (v_counts->>(v_done->>1))::int then v_winner:=(v_done->>0)::uuid;
  elsif (v_counts->>(v_done->>0))::int > (v_counts->>(v_done->>1))::int then v_winner:=(v_done->>1)::uuid; end if;
  v_result:=jsonb_build_object('num',p.num,'steps',v_secret->'steps','counts',v_counts,'winner',v_winner);
  update public.games set status='done',finished_at=now(),result=v_result where id=g.id;
  v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
  perform private.notify_user((v_done->>0)::uuid,'game',v_name,v_name || ' finished today''s ladder',
    jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','ladder'),'game:'||g.id::text);
  perform private.broadcast(v_couple,'game_move',jsonb_build_object('game_id',g.id,'kind','ladder_submit','user_id',uid,'payload','{}'::jsonb,'state',v_state));
  perform private.broadcast(v_couple,'game_done',jsonb_build_object('game_id',g.id,'status','done','result',v_result));
  return v_result;
end $$;

create or replace function public.pick_forfeit(p_game_id uuid,p_card text default null,p_custom text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; g public.games; v_card public.forfeit_cards; v_forfeit jsonb; v_result jsonb; v_name text; v_value text;
begin
  if uid is null then perform private.err('UNAUTHENTICATED'); end if;
  select o_couple,o_partner into v_couple,v_to from private.require_pair(uid);
  select * into g from public.games where id=p_game_id and couple_id=v_couple for update;
  if not found then perform private.err('GAME_NOT_FOUND'); end if;
  if g.kind<>'ladder' then perform private.err('INVALID_KIND'); end if;
  if g.status<>'done' then perform private.err('GAME_OVER'); end if;
  if g.result->>'winner' is null or (g.result->>'winner')::uuid<>uid then perform private.err('NOT_YOUR_TURN'); end if;
  if g.result ? 'forfeit' then perform private.err('FORFEIT_PICKED'); end if;
  if (p_card is null)=(p_custom is null) then perform private.err('INVALID_ARGS'); end if;
  if p_card is not null then
    select * into v_card from public.forfeit_cards where id=p_card and lang='en';
    if not found then perform private.err('INVALID_CARD'); end if;
    v_value:=p_card;
    v_forfeit:=jsonb_build_object('card',p_card,'by',uid,'at',now());
  else
    if char_length(btrim(p_custom)) not between 1 and 140 then perform private.err('INVALID_ARGS'); end if;
    perform private.require_pro(v_couple,'forfeit_custom');
    v_value:=btrim(p_custom);
    v_forfeit:=jsonb_build_object('custom',v_value,'by',uid,'at',now());
  end if;
  v_result:=jsonb_set(g.result,'{forfeit}',v_forfeit,true);
  update public.games set result=v_result where id=g.id;
  insert into public.game_moves (game_id,couple_id,user_id,kind,payload) values
    (g.id,v_couple,uid,'forfeit',jsonb_build_object('card',p_card,'custom',case when p_custom is not null then btrim(p_custom) end));
  perform private.broadcast(v_couple,'game_move',jsonb_build_object('game_id',g.id,'kind','forfeit','user_id',uid,
    'payload',jsonb_build_object('card',p_card,'custom',case when p_custom is not null then btrim(p_custom) end),'state',g.state));
  v_name:=coalesce(nullif(private.display_name_of(uid),''),'They');
  perform private.notify_user(v_to,'game',v_name,v_name || ' picked your ladder forfeit',
    jsonb_build_object('couple_id',v_couple,'game_id',g.id,'kind','forfeit'),'game:'||g.id::text);
  return v_result;
end $$;

revoke all on function private.live_draw_open(uuid), private.valid_game_drawing(jsonb),
  public.start_game(uuid,text,jsonb), public.game_move(uuid,text,jsonb),
  public.cancel_game(uuid), public.get_games(int), public.game_tally(date), public.ladder_today(), public.ladder_submit(text[]),
  public.pick_forfeit(uuid,text,text) from public, anon;
grant execute on function private.live_draw_open(uuid) to authenticated;
grant execute on function public.start_game(uuid,text,jsonb), public.game_move(uuid,text,jsonb), public.cancel_game(uuid),
  public.get_games(int), public.game_tally(date), public.ladder_today(), public.ladder_submit(text[]),
  public.pick_forfeit(uuid,text,text) to authenticated;
