// What "Our world" keeps on this phone, and the small message after a change. No network and no other screens in here,
// so the app shell can wipe it.
import { useSyncExternalStore } from 'react';
import { storage } from './mmkv';

// ---------------------------------------------------------------- the copy on this phone
const PREFIX = 'map:';
export const worldKey = (userId: string, coupleId: string) => `${PREFIX}world:${userId}:${coupleId}`;
let wipes = 0;
/** Changes with every full wipe, so an answer asked for before it is not saved after it. */
export const mapWipes = () => wipes;
const introKey = (userId: string) => `${PREFIX}intro:${userId}`;
/** Cities and notes must not outlive the account or the couple on this phone. `keep`: the one map still in use. */
export function forgetMaps(keep?: string): void {
  if (!keep) wipes++;
  for (const k of storage.getAllKeys()) if (k.startsWith(keep ? `${PREFIX}world:` : PREFIX) && k !== keep) storage.remove(k);
}
export const introSeen = (userId: string) => storage.getBoolean(introKey(userId)) === true;
export const markIntroSeen = (userId: string) => storage.set(introKey(userId), true);

// ---------------------------------------------------------------- "Rome is off your map. Undo"
export interface MapToast { id: number; text: string; undo?: { placeId: string; city: string } }
let toast: MapToast | null = null;
let count = 0;
const watchers = new Set<() => void>();
export function showMapToast(next: Omit<MapToast, 'id'> | null): void {
  toast = next && { ...next, id: ++count };
  watchers.forEach((w) => w());
}
/** Has a newer message taken this one's place? */
export const toastReplaced = (id: number) => !!toast && toast.id !== id;
export const useMapToast = () => useSyncExternalStore((w) => { watchers.add(w); return () => { watchers.delete(w); }; }, () => toast);
