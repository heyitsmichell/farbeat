// The offline city list (assets/map/cities.db, made by scripts/build-map-data.mjs): reading it and searching it.
// Everything happens on the phone. What someone types is never sent anywhere.

/** A city as the server takes it. */
export interface City { id: number; label: string; region: string | null; lat: number; lon: number }
export interface CityHit extends City { tz: string }
export interface CityList { regions: string[]; regionKeys: string[]; zones: string[]; rows: string[]; keys: string[] }

/** Letters that do not come apart into a plain letter and an accent. */
const PLAIN: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', ð: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i', þ: 'th' };
/** "São Paulo" and "sao  paulo" are the same search. The city list was folded the same way. */
export function foldCity(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[øłđðßæœıþ]/g, (ch) => PLAIN[ch])
    .replace(/['.’‘`ʻʼ]/g, '').replace(/[-\s]+/g, ' ').trim();
}

/** Two header lines (regions, time zones), then a city a line, biggest first. Throws on anything else. */
export function parseCities(text: string): CityList {
  const rows = text.split('\n');
  const regions = (rows.shift() ?? '').split('\t');
  const zones = (rows.shift() ?? '').split('\t');
  if (rows.length < 1000 || regions.length < 100 || rows[0].split('\t').length !== 7) throw new Error('CITIES_UNREADABLE');
  const keys = rows.map((row) => {
    const name = row.indexOf('\t') + 1;
    const key = row.indexOf('\t', name) + 1;
    const end = row.indexOf('\t', key);
    // "|" in front of every spelling, so one search finds the start of any of them
    return `|${end > key ? row.slice(key, end) : row.slice(name, key - 1).toLowerCase()}`;
  });
  return { regions, regionKeys: regions.map((r) => ` ${foldCity(r)}`), zones, rows, keys };
}

export function cityAt(list: CityList, i: number): CityHit {
  const [id, label, , region, lat, lon, zone] = list.rows[i].split('\t');
  return { id: parseInt(id, 36), label, region: list.regions[parseInt(region, 36)] || null, lat: Number(lat) / 100, lon: Number(lon) / 100, tz: list.zones[parseInt(zone, 36)] ?? '' };
}
const regionOf = (list: CityList, i: number) => list.regionKeys[parseInt(list.rows[i].split('\t')[3], 36)];

/**
 * Whole names first (in any spelling) with the three biggest cities of a region by that name ("Bali"), then names
 * that start with it, other spellings, and a later word. Bigger cities come first in each. "Lisbon, Maine" and "lisbon maine" look in that region only.
 */
export function searchCities(list: CityList, query: string, limit = 20): CityHit[] {
  const [namePart, ...regionPart] = query.split(',');
  const q = foldCity(namePart);
  const region = foldCity(regionPart.join(' '));
  if (q.length < 2) return [];
  const hits = find(list, q, region, limit);
  const cut = q.lastIndexOf(' ');
  if (!hits.length && !region && cut > 1) return find(list, q.slice(0, cut), q.slice(cut + 1), limit);
  return hits;
}
function find(list: CityList, q: string, region: string, limit: number): CityHit[] {
  const ranks: number[][] = [[], [], [], []];
  let ofRegion = 0;
  const first = `|${q}`;
  const later = ` ${q}`;
  const named = new Set(region ? [] : list.regionKeys.flatMap((r, i) => (r === later || r.startsWith(`${later}, `) ? [i.toString(36)] : [])));
  for (let i = 0; i < list.keys.length && ranks[0].length < limit; i++) {
    const key = list.keys[i];
    const at = key.indexOf(first);
    let rank = -1;
    if (at >= 0 && (key.length === at + first.length || key.includes(`${first}|`))) rank = 0;
    else if (named.size && ofRegion < 3 && named.has(list.rows[i].split('\t')[3])) { rank = 0; ofRegion++; }
    else if (at === 0) rank = 1;
    else if (at > 0) rank = 2;
    else if (key.includes(later)) rank = 3;
    if (rank < 0 || ranks[rank].length >= limit) continue;
    if (region && !regionOf(list, i).includes(` ${region}`)) continue;
    ranks[rank].push(i);
  }
  return ranks.flat().slice(0, limit).map((i) => cityAt(list, i));
}

/** What the server is sent: never the time zone, never what was typed. */
export const cityArg = ({ id, label, region, lat, lon }: City): City => ({ id, label, region, lat, lon });

/** A city handed from one page to the next in its address. */
export type CityParams = { id?: string; label?: string; region?: string; lat?: string; lon?: string };
export const cityFrom = (p: CityParams): City | null => {
  const [id, lat, lon] = [Number(p.id), Number(p.lat), Number(p.lon)];
  return p.label && p.lat && p.lon && Number.isInteger(id) && id > 0 && Number.isFinite(lat) && Number.isFinite(lon) ? { id, label: p.label, region: p.region || null, lat, lon } : null;
};
