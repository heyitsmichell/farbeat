// Saves the city picked at About you once the person is paired and the map is open for the couple.
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from './AppProvider';
import { errorCode } from './errors';
import { fetchWorld, setHomeCity, useMapOn, useRefreshMap } from './mapApi';
import { clearPendingCity, readPendingCity } from './pendingCity';
import { supabase } from './supabase';

/** Is the map open for everyone? Asked before there is a couple. Loading or any failure means no. */
export function useMapOpenForAll(): boolean {
  return useQuery({
    queryKey: ['map-open-for-all'], staleTime: 10 * 60_000, retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.from('app_config').select('map_enabled').eq('id', 1).maybeSingle();
      if (error) throw error;
      return (data as { map_enabled: boolean | null } | null)?.map_enabled === true;
    },
  }).data === true;
}

let saving = false;
async function save(userId: string): Promise<boolean> {
  if (saving || !readPendingCity(userId)) return false;
  saving = true;
  try {
    const world = await fetchWorld(); // asked fresh: a city chosen since then must win
    const city = readPendingCity(userId); // gone if they signed out meanwhile
    if (!city) return false;
    if (!world.mine) await setHomeCity(city);
    clearPendingCity(userId);
    return true;
  } catch (e) {
    // The server will never take this one. Anything else waits for the next start or focus.
    if (['INVALID_ARGS', 'INVALID_TEXT'].includes(errorCode(e) ?? '')) clearPendingCity(userId);
    return false;
  } finally { saving = false; }
}

export function usePendingCity(): void {
  const userId = useAuth().session?.user.id;
  const on = useMapOn();
  const refresh = useRefreshMap();
  useEffect(() => {
    if (!on || !userId) return;
    const run = () => void save(userId).then((done) => { if (done) void refresh(); });
    run();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') run(); });
    return () => sub.remove();
  }, [on, userId, refresh]);
}
