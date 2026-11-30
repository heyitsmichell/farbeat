-- R9-02: the letter push copy depends on how the letter unlocks. Only the copy changes; same security as before.
create or replace function private.trg_letter_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text; v_tz text; v_body text;
begin
  perform private.broadcast(new.couple_id, 'letter_sent', jsonb_build_object(
    'letter_id', new.id, 'author_id', new.author_id, 'title', new.title));
  select coalesce(display_name, 'Your partner') into v_name from public.profiles where id = new.author_id;
  select anchor_timezone into v_tz from public.couples where id = new.couple_id;
  v_body := case new.unlock_type
    when 'date' then v_name || ' sealed a letter for ' || to_char(new.unlock_at at time zone coalesce(v_tz, 'UTC'), 'FMDD Mon') || ' 💌'
    when 'reunion' then v_name || ' sealed a letter for when you''re together 💌'
    else v_name || ' left you a letter 💌'
  end;
  perform private.notify_user(new.recipient_id, 'letter_sent', v_name, v_body,
    jsonb_build_object('couple_id', new.couple_id, 'letter_id', new.id), 'letter');
  return new;
end $$;

revoke all on function private.trg_letter_after_insert() from public, anon, authenticated;
