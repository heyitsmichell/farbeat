-- QA-E16: mission copy names the partner. Catalog bodies carry a {partner} placeholder;
-- get_my_mission / swap_mission substitute the partner's display name ('your partner' if unset).

create or replace function private.mission_text(p_body text, p_partner uuid)
returns text language sql stable security definer set search_path = '' as $$
  select replace(p_body, '{partner}',
    coalesce(nullif(btrim((select display_name from public.profiles where id = p_partner)), ''), 'your partner'))
$$;
revoke all on function private.mission_text(text, uuid) from public, anon, authenticated;

-- rewrite catalog rows in place (matched on the old body, so mission ids and user history are kept)
update public.mission_catalog c set body = v.new_body
  from (values
  ('Write down three small things you noticed about them this week and tell them one tonight.', 'Write down three small things you noticed about {partner} this week and tell them one tonight.'),
  ('Draw them something badly on purpose and send a photo of it.', 'Draw {partner} something badly on purpose and send a photo of it.'),
  ('Mail them a postcard or a folded handwritten note. Stamps only, nothing fancy.', 'Mail {partner} a postcard or a folded handwritten note. Stamps only, nothing fancy.'),
  ('Cook something they love and send a photo of how it actually turned out.', 'Cook something {partner} loves and send a photo of how it actually turned out.'),
  ('Pick a song that reminds you of them and tell them which line, and why.', 'Pick a song that reminds you of {partner} and tell them which line, and why.'),
  ('Wear something they gave you today and tell them at the end of the day.', 'Wear something {partner} gave you today and tell them at the end of the day.'),
  ('Learn one phrase in a language they speak or like and slip it into a message.', 'Learn one phrase in a language {partner} speaks or likes and slip it into a message.'),
  ('Take a ten-minute walk and send a photo of the first thing that makes you think of them.', 'Take a ten-minute walk and send a photo of the first thing that makes you think of {partner}.'),
  ('Make a playlist of five songs for their commute or bedtime and put them in an order that means something.', 'Make a playlist of five songs for {partner}''s commute or bedtime and put the songs in an order that means something.'),
  ('Ask about a childhood memory you have not heard yet, then ask two follow-up questions.', 'Ask {partner} about a childhood memory you have not heard yet, then ask two follow-up questions.'),
  ('Plan a meal you would cook together in the same kitchen and write out the shopping list.', 'Plan a meal you would cook with {partner} in the same kitchen and write out the shopping list.'),
  ('Send the name of a book, show, or podcast episode you want to share, plus one reason.', 'Send {partner} the name of a book, show, or podcast episode you want to share, plus one reason.'),
  ('Write a note and tuck it in your bag for your next visit. Tell them it exists, not what it says.', 'Write a note and tuck it in your bag for your next visit. Tell {partner} it exists, not what it says.'),
  ('Show them your desk or table right now, mess included.', 'Show {partner} your desk or table right now, mess included.'),
  ('Tell them about a small thing that went wrong today and how you got through it.', 'Tell {partner} about a small thing that went wrong today and how you got through it.'),
  ('Find a cafe or park near them on a map and say what you would order or do there.', 'Find a cafe or park near {partner} on a map and say what you would order or do there.'),
  ('Send a photo of something blue near you and ask them to find something blue near them.', 'Send a photo of something blue near you and ask {partner} to find something blue too.'),
  ('Write the first line of a story about the two of you and ask them to write the second.', 'Write the first line of a story about the two of you and ask {partner} to write the second.'),
  ('Tell them one thing they do that makes your day easier, in one specific sentence.', 'Tell {partner} one specific thing that makes your day easier.'),
  ('Buy one small thing you would give them in person and keep it for your next visit.', 'Buy one small thing you would give {partner} in person and keep it for your next visit.'),
  ('Take a photo of your shoes by the door and say where you would walk with them next.', 'Take a photo of your shoes by the door and say where you would walk with {partner} next.'),
  ('Pick three photos from this month you want them to see and explain each in one line.', 'Pick three photos from this month you want {partner} to see and explain each in one line.'),
  ('Swap morning routines. Describe yours step by step, then ask for theirs.', 'Swap morning routines. Describe yours step by step, then ask about {partner}''s.'),
  ('Leave them a voice note before bed about what you are looking forward to tomorrow.', 'Leave {partner} a voice note before bed about what you are looking forward to tomorrow.'),
  ('Fold a paper heart or star, take a photo of it, and tell them where it will sit.', 'Fold a paper heart or star, take a photo of it, and tell {partner} where it will sit.'),
  ('Ask what is on their mind this week, and listen without trying to fix it.', 'Ask {partner} what is on their mind this week, and listen without trying to fix it.'),
  ('Find a recipe from their home town or country and cook a simple version.', 'Find a recipe from {partner}''s home town or country and cook a simple version.'),
  ('Send a photo of the sky from your side and ask for theirs at the same moment.', 'Send a photo of the sky from your side and ask {partner} for theirs at the same moment.'),
  ('Teach them one thing you know well, in three messages or fewer.', 'Teach {partner} one thing you know well, in three messages or fewer.'),
  ('Thank them for something small they did recently that you did not mention at the time.', 'Thank {partner} for something small you did not mention at the time.'),
  ('Choose a smell, taste, or sound that means home to you and describe it to them.', 'Choose a smell, taste, or sound that means home to you and describe it to {partner}.')
  ) as v(old_body, new_body)
 where c.body = v.old_body
   and not exists (select 1 from public.mission_catalog x where x.body = v.new_body);

create or replace function public.get_my_mission()
returns table (mission_id uuid, body text, week_start date, swaps int, done_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; um public.user_missions;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  um := private.ensure_mission(uid, v_couple);
  return query select um.mission_id, private.mission_text(c.body, v_to), um.week_start, um.swaps, um.done_at
                 from public.mission_catalog c where c.id = um.mission_id;
end $$;

create or replace function public.swap_mission()
returns table (mission_id uuid, body text, week_start date, swaps int, done_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; v_to uuid; um public.user_missions; v_new uuid;
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  perform private.require_pro(v_couple, 'mission_swap'); -- Couple Pro
  um := private.ensure_mission(uid, v_couple);
  if um.done_at is not null then perform private.err('MISSION_DONE'); end if;
  if um.swaps >= 2 then perform private.err('SWAP_LIMIT'); end if;
  v_new := private.pick_mission(uid, um.mission_id);
  update public.user_missions u set mission_id = v_new, swaps = u.swaps + 1
   where u.id = um.id returning * into um;
  return query select um.mission_id, private.mission_text(c.body, v_to), um.week_start, um.swaps, um.done_at
                 from public.mission_catalog c where c.id = um.mission_id;
end $$;
