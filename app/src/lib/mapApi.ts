// "Our world": calls and queries.
import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth, useMyCouple } from './AppProvider';
import { errorCode } from './errors';
import { retryDroppedConnection } from './fundLogic';
import { storage } from './mmkv';
import { forgetMaps, mapWipes, worldKey } from './mapStore';
import { cityArg, type City } from './cities';
import { parseWorld, type LoosePhoto, type MapState, type PlaceKind, type World } from './mapLogic';
import { qk } from '../sync/realtime';

// every write below can be sent twice without doing its work twice
const rpc = <T>(name: string, args?: Record<string, unknown>): Promise<T> => retryDroppedConnection(async () => {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data as T;
});
export const setHomeCity = (city: City) => rpc<void>('set_home_city', { p_city: cityArg(city) });
export const fetchWorld = () => rpc<World>('get_our_world');
export const setHomeOptions = (o: { hidden?: boolean; weather?: boolean }) => rpc<void>('set_home_options', { p_hidden: o.hidden ?? null, p_weather: o.weather ?? null });
export const savePlace = (p: { id: string; city: City; kind: PlaceKind; month: string | null; note: string | null }) =>
  rpc<void>('save_place', { p_id: p.id, p_city: cityArg(p.city), p_kind: p.kind, p_month: p.kind === 'been' ? p.month : null, p_note: p.note });
export const editPlace = (p: { id: string; kind: PlaceKind; month: string | null; note: string | null }) =>
  rpc<void>('edit_place', { p_id: p.id, p_kind: p.kind, p_month: p.kind === 'been' ? p.month : null, p_note: p.note });
export const removePlace = (id: string, all: boolean) => rpc<void>('remove_place', { p_id: id, p_all: all });
export const restorePlace = (id: string) => rpc<void>('restore_place', { p_id: id });
export const setVisitCity = (visitId: string, city: City | null) => rpc<void>('set_visit_city', { p_visit_id: visitId, p_city: city && cityArg(city) });
export const setMemoryPlace = (memoryId: string, city: City | null) => rpc<void>('set_memory_place', { p_memory_id: memoryId, p_city: city && cityArg(city) });

function useIds() {
  const userId = useAuth().session?.user.id ?? '';
  const couple = useMyCouple().data?.couple;
  const coupleId = couple?.status === 'active' ? couple.id : ''; // the map closes the moment a couple ends
  return { userId, coupleId };
}
export const fetchMapState = () => rpc<MapState>('get_map_state');
/** Is the map open for this couple, and how many photos they may add. A server without the map answers with an error: off. */
export function useMapState() {
  const { coupleId } = useIds();
  return useQuery({ queryKey: qk.mapState(coupleId), enabled: !!coupleId, retry: 1, staleTime: 5 * 60_000, queryFn: fetchMapState });
}
export const useMapOn = (): boolean => useMapState().data?.enabled === true;

/** The world saved on this phone by the last good answer. */
export const savedWorld = (userId: string, coupleId: string): World | undefined =>
  userId && coupleId ? parseWorld(storage.getString(worldKey(userId, coupleId))) ?? undefined : undefined;
/** Ask for the world and keep a copy. */
export async function fetchWorldSaved(userId: string, coupleId: string): Promise<World> {
  const key = worldKey(userId, coupleId);
  const before = mapWipes();
  try {
    const w = await rpc<World>('get_our_world');
    if (before !== mapWipes()) return w; // signed out or unpaired meanwhile: keep nothing
    forgetMaps(key);
    storage.set(key, JSON.stringify(w));
    return w;
  } catch (e) {
    if (['MAP_OFF', 'NOT_PAIRED'].includes(errorCode(e) ?? '')) forgetMaps();
    throw e;
  }
}

export function useWorld(on = true) {
  const { userId, coupleId } = useIds();
  return useQuery({
    queryKey: qk.map(coupleId), enabled: on && !!coupleId && !!userId, retry: 1,
    networkMode: 'always', // offline must say so, over the saved map
    initialData: () => savedWorld(userId, coupleId),
    initialDataUpdatedAt: 0,
    queryFn: () => fetchWorldSaved(userId, coupleId),
  });
}
export function useRefreshMap() {
  const qc = useQueryClient();
  const { coupleId } = useIds();
  return useCallback((also: 'weather' | 'memories' | null = null) => Promise.all([
    qc.invalidateQueries({ queryKey: qk.map(coupleId) }),
    qc.invalidateQueries({ queryKey: ['map-photos'] }),
    also === 'weather' ? qc.invalidateQueries({ queryKey: ['my-profile'] }) : null,
    also === 'memories' ? qc.invalidateQueries({ queryKey: qk.mapState(coupleId) }) : null,
  ]).then(() => {}, () => {}), [qc, coupleId]);
}

// ---------------------------------------------------------------- photos on the map
const PHOTO_COLS = 'id, storage_path, caption, milestone_date, created_at, place_id';
/** The newest photos of a pin. Read from the memories themselves, so hidden and deleted ones never show. */
export function usePlacePhotos(placeIds: string[], limit = 3) {
  return useQuery({
    queryKey: ['map-photos', placeIds.join('|')], enabled: placeIds.length > 0, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('memories').select(PHOTO_COLS).in('place_id', placeIds.slice(0, 100))
        .not('storage_path', 'is', null).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return data as LoosePhoto[];
    },
  });
}
/** My newest photos, for "No place yet": only the author can give a memory its place. */
export function useMyPhotos(on: boolean) {
  const { userId, coupleId } = useIds();
  return useQuery({
    queryKey: ['map-photos', 'mine', coupleId, userId], enabled: on && !!coupleId && !!userId, staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('memories').select(PHOTO_COLS).eq('couple_id', coupleId).eq('user_id', userId)
        .not('storage_path', 'is', null).order('created_at', { ascending: false }).limit(200);
      if (error) throw error;
      return data as LoosePhoto[];
    },
  });
}
/** The place of one memory, once the map is on and the place is on it. */
export function useMemoryPlace(memoryId: string | undefined) {
  const on = useMapOn();
  const world = useWorld(on).data;
  const q = useQuery({
    queryKey: ['map-photos', 'memory', memoryId], enabled: on && !!memoryId,
    queryFn: async () => {
      const { data, error } = await supabase.from('memories').select('place_id').eq('id', memoryId!).maybeSingle();
      if (error) throw error;
      return (data as { place_id: string | null } | null)?.place_id ?? null;
    },
  });
  return useMemo(() => (on && q.data ? world?.places.find((p) => p.id === q.data) ?? null : null), [on, q.data, world]);
}
