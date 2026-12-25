// "Our world": what the server returns and what the screens make of it. Pure: no React, no network.
import type { City } from './cities';

export interface Home { city_id: number; label: string; region: string | null; lat: number; lon: number }
export interface MyHome extends Home { hidden: boolean; weather: boolean }
export type PlaceKind = 'been' | 'someday';
/** One time in a city. `month` is the first day of a month. */
export interface PlaceRow extends Home {
  id: string; kind: PlaceKind; month: string | null; note: string | null; created_by: string | null; visit_id: string | null;
}
export interface Trip { visit_id: string; place: string | null; under_way: boolean; place_id: string | null; city_id: number | null; label: string | null; region: string | null; lat: number | null; lon: number | null }
export interface OpenVisit { id: string; place: string | null; month: string }
export interface World { mine: MyHome | null; theirs: Home | null; places: PlaceRow[]; trip: Trip | null; visits_without_city: OpenVisit[] }
export interface MapState { enabled: boolean; premium: boolean; photo_limit: number | null; photos_used: number }

/** A pin: every time in one city, of one kind. `rows` runs newest month first, months unknown last. */
export interface Pin extends Home { key: string; kind: PlaceKind; rows: PlaceRow[] }

export const pinKey = (cityId: number, kind: PlaceKind): string => `${cityId}:${kind}`;
export function pinsOf(places: PlaceRow[]): Pin[] {
  const pins = new Map<string, Pin>();
  for (const p of places) {
    const key = pinKey(p.city_id, p.kind);
    const pin = pins.get(key);
    if (pin) pin.rows.push(p);
    else pins.set(key, { key, kind: p.kind, city_id: p.city_id, label: p.label, region: p.region, lat: p.lat, lon: p.lon, rows: [p] });
  }
  for (const pin of pins.values()) pin.rows.sort((a, b) => (b.month ?? '').localeCompare(a.month ?? ''));
  return [...pins.values()];
}
export const latestMonth = (pin: Pin): string | null => pin.rows[0]?.month ?? null;

const EARTH_KM = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;
export function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return Math.round(2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h))));
}

/** 'May 2026' from '2026-05-01'. */
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function monthText(month: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})/.exec(month ?? '');
  const name = m && MONTH_NAMES[Number(m[2]) - 1];
  return m && name ? `${name} ${m[1]}` : null;
}
export const monthOnly = (month: string): string => MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? '';
/** '2026-05-01' moved by whole months, never past `now`'s month. */
export function shiftMonth(month: string, by: number, now: Date = new Date()): string {
  const n = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  const top = now.getFullYear() * 12 + now.getMonth();
  const at = Math.max(1970 * 12, Math.min(top, n));
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}-01`;
}
export const thisMonth = (now: Date = new Date()): string => shiftMonth(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`, 0, now);

export type Headline =
  | { kind: 'together'; place: string; cities: number; someday: number }
  | { kind: 'same' }
  | { kind: 'apart'; km: number; met: boolean }
  | { kind: 'waiting' } // my city is there, theirs is not (or is hidden: it looks the same)
  | { kind: 'empty' }
  | { kind: 'counts'; cities: number; someday: number };
export function headlineOf(w: World): Headline {
  const pins = pinsOf(w.places);
  const cities = pins.filter((p) => p.kind === 'been').length;
  const someday = pins.length - cities;
  const place = w.trip?.under_way ? w.trip.label ?? w.trip.place : null;
  if (place) return { kind: 'together', place, cities, someday };
  if (w.mine && w.theirs) {
    return w.mine.city_id === w.theirs.city_id ? { kind: 'same' } : { kind: 'apart', km: kmBetween(w.mine, w.theirs), met: cities > 0 };
  }
  if (w.mine && !pins.length) return { kind: 'waiting' };
  if (!pins.length) return { kind: 'empty' };
  return { kind: 'counts', cities, someday };
}

/** "No place yet": past visits without a city, and my photos that are not on the map. */
export interface LoosePhoto { id: string; storage_path: string | null; caption: string | null; milestone_date: string | null; created_at: string; place_id: string | null }
export const loosePhotos = (photos: LoosePhoto[], w: World): LoosePhoto[] => {
  const known = new Set(w.places.map((p) => p.id));
  return photos.filter((m) => !m.place_id || !known.has(m.place_id));
};

/** The city of the visit a day belongs to: the one under way, or the only visit city of that month. */
export function cityForDay(w: World, day: string, today: string): { city: City; month: string | null } | null {
  const t = w.trip;
  if (day === today && t?.under_way && t.city_id && t.label && t.lat !== null && t.lon !== null) {
    return { city: { id: t.city_id, label: t.label, region: t.region, lat: t.lat, lon: t.lon }, month: null };
  }
  const found = w.places.filter((p) => p.visit_id && p.month?.slice(0, 7) === day.slice(0, 7));
  const one = found[0];
  if (!one || found.some((p) => p.city_id !== one.city_id)) return null;
  return { city: { id: one.city_id, label: one.label, region: one.region, lat: one.lat, lon: one.lon }, month: one.month };
}

/** Photo places left on Free; null = no limit. */
export const photosLeft = (s: MapState | undefined): number | null => (!s || s.photo_limit === null ? null : Math.max(0, s.photo_limit - s.photos_used));

/** Only what the last visit to the screen may show offline; anything odd is dropped, not shown. */
export function parseWorld(raw: string | undefined): World | null {
  if (!raw) return null;
  try {
    const w = JSON.parse(raw) as World;
    return Array.isArray(w.places) && Array.isArray(w.visits_without_city) ? w : null;
  } catch { return null; }
}

/** The home a place is closer to, or null when it is in one of them or no home is known. */
export function nearerHome(w: World, p: { city_id: number; lat: number; lon: number }): { whose: 'mine' | 'theirs'; km: number } | null {
  if ([w.mine, w.theirs].some((h) => h?.city_id === p.city_id)) return null;
  const mine = w.mine ? kmBetween(w.mine, p) : Infinity;
  const theirs = w.theirs ? kmBetween(w.theirs, p) : Infinity;
  if (mine === Infinity && theirs === Infinity) return null;
  return mine <= theirs ? { whose: 'mine', km: mine } : { whose: 'theirs', km: theirs };
}

/** The steps for adding the distance widget by hand. Android's first one needs the button, so it goes when pinning can't be used. */
export function widgetSteps(ios: boolean, canPin: boolean) {
  if (ios) return ['distance.iosStep1', 'distance.iosStep2', 'distance.iosStep3', 'distance.iosStep4'] as const;
  const byHand = ['distance.androidStep2', 'distance.androidStep3'] as const;
  return canPin ? (['distance.androidStep1', ...byHand] as const) : byHand;
}
