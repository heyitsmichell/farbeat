-- QA R15-03: an awake recipient only got a visible push, which never wakes the Android headless widget task.
-- Also queue a data-only (silent) 'song' row for awake recipients; asleep recipients already get one from notify_user.
create or replace function public.send_song(
  p_client_id uuid, p_provider text, p_url text, p_title text, p_artist text, p_art_url text, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  v_couple uuid; v_to uuid; v_tz text; v_today int; v_name text; v_rows int;
  v_title text := nullif(btrim(p_title), '');
  v_artist text := nullif(btrim(p_artist), '');
  v_note text := nullif(btrim(p_note), '');
begin
  select o_couple, o_partner into v_couple, v_to from private.require_pair(uid);
  if p_client_id is null then perform private.err('INVALID_ID'); end if;
  perform pg_advisory_xact_lock(hashtextextended('song:' || uid::text, 0));
  if exists (select 1 from public.songs where id = p_client_id) then
    if not exists (select 1 from public.songs where id = p_client_id and sender_id = uid) then
      perform private.err('ID_CONFLICT');
    end if;
    return p_client_id; -- idempotent replay
  end if;
  if p_provider is null or p_provider not in ('spotify','apple','youtube') then perform private.err('INVALID_PROVIDER'); end if;
  if not private.valid_song_url(p_provider, p_url) then perform private.err('INVALID_URL'); end if;
  if v_title is null or char_length(v_title) > 200 then perform private.err('INVALID_TITLE'); end if;
  if v_artist is not null and char_length(v_artist) > 200 then perform private.err('INVALID_ARTIST'); end if;
  if not private.valid_song_art(p_art_url) then perform private.err('INVALID_ART'); end if;
  if v_note is not null and char_length(v_note) > 80 then perform private.err('INVALID_NOTE'); end if;
  select timezone into v_tz from public.profiles where id = uid;
  select count(*) into v_today from public.songs
   where sender_id = uid and (created_at at time zone v_tz)::date = (now() at time zone v_tz)::date;
  if v_today >= 1 then perform private.require_pro(v_couple, 'song'); end if; -- Couple Pro: more than one a day
  if v_today >= 50 then perform private.err('RATE_LIMITED'); end if;
  insert into public.songs (id, couple_id, sender_id, recipient_id, provider, url, title, artist, art_url, note)
  values (p_client_id, v_couple, uid, v_to, p_provider, p_url, v_title, v_artist, p_art_url, v_note)
  on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return p_client_id; end if;
  perform private.broadcast(v_couple, 'song', jsonb_build_object('id', p_client_id, 'sender_id', uid, 'state', 'sent'));
  v_name := private.display_name_of(uid);
  perform private.notify_user(v_to, 'song', v_name, v_name || ' sent you a song: ' || left(v_title, 60),
    jsonb_build_object('couple_id', v_couple, 'sender_id', uid, 'song_id', p_client_id), 'song');
  if not private.is_asleep(v_to) then -- widget refresh; the asleep path already queued a silent row
    insert into public.notification_outbox (recipient_id, kind, payload, silent, collapse_key)
    values (v_to, 'song', jsonb_build_object('couple_id', v_couple, 'sender_id', uid, 'song_id', p_client_id), true, 'song_refresh');
  end if;
  return p_client_id;
end $$;


revoke all on function public.send_song(uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.send_song(uuid, text, text, text, text, text, text) to authenticated;
