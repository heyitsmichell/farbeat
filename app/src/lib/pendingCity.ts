// The city picked at About you, before there is a couple to save it for. Kept on this phone only, per account.
// Not under the "map:" prefix: forgetMaps() wipes that while unpaired, which is exactly when this is waiting.
import { storage } from './mmkv';
import type { City } from './cities';

const PREFIX = 'pendingCity:';
export function readPendingCity(userId: string): City | null {
  try { return JSON.parse(storage.getString(PREFIX + userId) ?? 'null') as City | null; } catch { return null; }
}
export const keepPendingCity = (userId: string, city: City) => storage.set(PREFIX + userId, JSON.stringify(city));
export const clearPendingCity = (userId: string) => { storage.remove(PREFIX + userId); };
/** Sign-out and account deletion. */
export function forgetPendingCities(): void {
  for (const k of storage.getAllKeys()) if (k.startsWith(PREFIX)) storage.remove(k);
}
