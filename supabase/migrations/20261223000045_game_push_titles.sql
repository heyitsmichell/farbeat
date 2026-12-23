-- P2-112: a game push used the sender's name as title and started the body with the same name.
-- Re-creates only private.notify_user (live definition = 20261130000025_pro_gates.sql):
-- for p_kind = 'game' the title is the game's name. create or replace keeps the existing grants.
create or replace function private.notify_user(
  p_recipient uuid, p_kind text, p_title text, p_body text, p_data jsonb,
  p_collapse text default null, p_urgent boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare v_asleep boolean; v_dnw boolean; v_digest_at timestamptz; v_couple uuid; v_from uuid; v_name text;
  v_title text := p_title; v_game_id text;
begin
  if p_kind = 'game' then
    v_game_id := p_data ->> 'game_id';
    -- separate if: the cast must only run once the text is known to be a uuid
    if v_game_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select coalesce(case g.kind
               when 'draw_guess' then 'Draw & guess'
               when 'ladder' then 'Daily ladder'
               when 'remember' then 'Remember us?'
               when 'twenty' then '20 questions'
               when 'hunt' then 'Scavenger hunt'
               when 'story' then 'Story chain'
             end, p_title)
        into v_title from public.games g where g.id = v_game_id::uuid;
      if not found then v_title := p_title; end if; -- select into nulls the target on no row
    end if;
  end if;
  select do_not_wake into v_dnw from public.profiles where id = p_recipient;
  if exists (select 1 from public.user_prefs up where up.user_id = p_recipient and up.prefs -> 'urgent_breaks_quiet' = 'false'::jsonb) then
    v_dnw := true; -- urgent pushes no longer break quiet hours
  end if;
  v_asleep := private.is_asleep(p_recipient);
  if not v_asleep or (p_urgent and not coalesce(v_dnw, false)) then
    insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key)
    values (p_recipient, p_kind, v_title, p_body, p_data, false, p_collapse);
  else
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    values (p_recipient, p_kind, p_data, true, p_collapse);
    v_digest_at := private.next_sleep_end(p_recipient);
    if not exists (select 1 from public.notification_outbox
                   where recipient_id = p_recipient and kind = 'digest' and sent_at is null
                     and deliver_after = v_digest_at) then
      v_couple := private.active_couple_of(p_recipient);
      v_from := case when v_couple is null then null else private.partner_of(v_couple, p_recipient) end;
      select nullif(btrim(display_name), '') into v_name from public.profiles where id = v_from;
      insert into public.notification_outbox (recipient_id, kind, title, body, payload, silent, collapse_key, deliver_after)
      values (p_recipient, 'digest', 'Good morning',
              coalesce(v_name, 'Your partner') || ' left you something while you slept 💌',
              jsonb_build_object('digest', true), false, 'digest', v_digest_at);
    end if;
  end if;
end $$;
