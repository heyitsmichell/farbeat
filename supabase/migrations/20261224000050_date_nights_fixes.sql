-- Fixes to 0049 (date nights), which is live.

-- ---------------------------------------------------------------- Portrait swap, step 3
-- the shared drawing page showed each other's drawing; started sessions keep their own copy of the steps
update public.date_kits k
   set steps = (select jsonb_agg(case when e.s->>'title' = 'Draw each other'
                  then e.s || '{"kind":"timer","seconds":300,"feature":null,"first":null,"body":"On paper or on your phone. No peeking."}'::jsonb
                  else e.s end order by e.n)
                  from jsonb_array_elements(k.steps) with ordinality e(s, n)),
       updated_at = now()
 where k.id = '0da7e000-0000-4000-8000-000000000004'
   and exists (select 1 from jsonb_array_elements(k.steps) x(s)
                where x.s->>'title' = 'Draw each other' and x.s->>'kind' <> 'timer');

-- ---------------------------------------------------------------- prep and bucket ticks
create or replace function public.date_prep_set(p_kit uuid, p_index int, p_done boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; k public.date_kits; v_old int[]; v_new int[]; v_n int;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  k := private.date_kit_for(p_kit, v_couple);
  v_n := jsonb_array_length(k.prep);
  if p_index is null or p_done is null or p_index < 0 or p_index >= v_n then perform private.err('INVALID_ARGS'); end if;
  select done into v_old from public.date_prep where couple_id = v_couple and user_id = uid and kit_id = k.id;
  v_old := coalesce(v_old, '{}'::int[]);
  v_new := array(select distinct x from unnest(v_old || p_index) x
                  where x < v_n and (p_done or x <> p_index) order by x);
  insert into public.date_prep (couple_id, user_id, kit_id, done) values (v_couple, uid, k.id, v_new)
  on conflict (couple_id, user_id, kit_id) do update set done = excluded.done, updated_at = now();
  -- complete <-> not complete, either way; partial edits stay silent
  if (cardinality(v_new) = v_n) <> (cardinality(v_old) = v_n) then
    perform private.date_changed(v_couple, jsonb_build_object('kit_id', k.id));
  end if;
  return public.get_date_kit(k.id);
end $$;

create or replace function public.bucket_done(p_id uuid, p_done boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_couple uuid; w public.vault_items;
begin
  select o_couple into v_couple from private.require_pair(uid);
  perform private.visit_lock(v_couple);
  perform private.visit_write_guard(uid);
  w := private.bucket_wish_for(p_id, v_couple);
  if p_done is null then perform private.err('INVALID_ARGS'); end if;
  -- a hand tick or untick takes over from the idea that ticked it, even when nothing changes
  update public.visit_items set wish_ticked = false where wish_id = p_id and wish_ticked;
  if w.done <> p_done then
    update public.vault_items set done = p_done where id = p_id;
    perform private.date_changed(v_couple);
  end if;
  return public.get_bucket();
end $$;

revoke all on function public.date_prep_set(uuid, int, boolean), public.bucket_done(uuid, boolean) from public, anon;
grant execute on function public.date_prep_set(uuid, int, boolean), public.bucket_done(uuid, boolean) to authenticated;
