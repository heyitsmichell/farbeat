import { readFileSync } from 'fs';
import { join } from 'path';
import land from '../src/data/land.json';
import { cityArg, foldCity, parseCities, searchCities } from '../src/lib/cities';
import { distanceText } from '../src/lib/distanceUnits';
import { cityForDay, headlineOf, kmBetween, loosePhotos, monthText, parseWorld, photosLeft, pinsOf, shiftMonth, thisMonth, type Home, type PlaceRow, type World, nearerHome } from '../src/lib/mapLogic';
import { buildScene, decodeRing, fitView, landPath, midLon, placeLabels, readLand, toScreen, unwrap, type MarkerKind } from '../src/lib/mapGeometry';

const home = (city_id: number, label: string, lat: number, lon: number): Home => ({ city_id, label, region: null, lat, lon });
const SIN = home(1, 'Singapore', 1.3, 103.9);
const LIS = home(2, 'Lisbon', 38.7, -9.1);
const ROME = home(3, 'Rome', 41.89, 12.51);
let n = 0;
const place = (at: Home, kind: 'been' | 'someday' = 'been', month: string | null = null, more: Partial<PlaceRow> = {}): PlaceRow =>
  ({ ...at, id: `p${n++}`, kind, month, note: null, created_by: 'a', visit_id: null, ...more });
const world = (w: Partial<World> = {}): World => ({ mine: null, theirs: null, places: [], trip: null, visits_without_city: [], ...w });
const trip = (under_way: boolean, city: Home | null, name: string | null = null) =>
  ({ visit_id: 'v', place: name, under_way, place_id: null, city_id: city?.city_id ?? null, label: city?.label ?? null, region: null, lat: city?.lat ?? null, lon: city?.lon ?? null });

describe('the city list', () => {
  const file = readFileSync(join(__dirname, '../assets/map/cities.db'), 'utf8');
  const list = parseCities(file);
  const first = (q: string) => searchCities(list, q)[0];
  it('finds a city whatever way it is typed', () => {
    expect(first('lisbon')).toMatchObject({ label: 'Lisbon', region: 'Portugal', tz: 'Europe/Lisbon' });
    for (const [q, label] of [['Sao Paulo', 'São Paulo'], ['são paulo', 'São Paulo'], ['cologne', 'Köln'], ['Köln', 'Köln'], ['bombay', 'Mumbai'], ['Kiev', 'Kyiv'], ['Lisboa', 'Lisbon'], ['new york', 'New York City'], ['tromsø', 'Tromsø'], ['  SINGAPORE ', 'Singapore']]) {
      expect(first(q)?.label).toBe(label);
    }
  });
  it('looks in a region when one is given', () => {
    expect(first('Lisbon, Maine')?.region).toBe('Maine, United States');
    expect(first('lisbon maine')?.region).toBe('Maine, United States');
    expect(first('Bali')).toMatchObject({ label: 'Denpasar', region: 'Bali, Indonesia' });
  });
  it('has nothing for one letter or nonsense', () => {
    expect(searchCities(list, 'l')).toEqual([]);
    expect(searchCities(list, 'qqxqzz')).toEqual([]);
    expect(searchCities(list, 'san').length).toBe(20);
  });
  it('sends only the city itself, within what the server takes', () => {
    const c = first('paris');
    expect(Object.keys(cityArg(c)).sort()).toEqual(['id', 'label', 'lat', 'lon', 'region']);
    for (const row of list.rows) {
      const [id, label, , region, lat, lon] = row.split('\t');
      if (!(parseInt(id, 36) > 0 && label.length <= 80 && (list.regions[parseInt(region, 36)] ?? 'x'.repeat(200)).length <= 120 && Math.abs(Number(lat)) <= 9000 && Math.abs(Number(lon)) <= 18000)) throw new Error(row);
    }
  });
  it('refuses a damaged file', () => {
    expect(() => parseCities('')).toThrow();
    expect(() => parseCities('<html>\nnope')).toThrow();
  });
  it('folds the way the list was folded', () => { expect(foldCity(' Saint-Denis’ ')).toBe('saint denis'); });
});

describe('places', () => {
  it('makes one pin a city and kind, newest month first', () => {
    const pins = pinsOf([place(ROME, 'been', '2025-01-01'), place(ROME), place(ROME, 'been', '2026-05-01'), place(ROME, 'someday')]);
    expect(pins.map((p) => [p.key, p.rows.length])).toEqual([['3:been', 3], ['3:someday', 1]]);
    expect(pins[0].rows.map((r) => r.month)).toEqual(['2026-05-01', '2025-01-01', null]);
  });
  it('measures between the rounded cities', () => {
    expect(kmBetween(SIN, LIS)).toBeGreaterThan(11800);
    expect(kmBetween(SIN, LIS)).toBeLessThan(11950);
    expect(kmBetween(SIN, SIN)).toBe(0);
    expect(distanceText(11886, 'km')).toBe('11,886 km');
  });
  it('picks one headline', () => {
    expect(headlineOf(world())).toEqual({ kind: 'empty' });
    expect(headlineOf(world({ mine: { ...SIN, hidden: false, weather: false } }))).toEqual({ kind: 'waiting' });
    const both = { mine: { ...SIN, hidden: false, weather: false }, theirs: LIS };
    expect(headlineOf(world(both))).toMatchObject({ kind: 'apart', met: false });
    expect(headlineOf(world({ ...both, places: [place(ROME)] }))).toMatchObject({ kind: 'apart', met: true });
    expect(headlineOf(world({ ...both, theirs: SIN }))).toEqual({ kind: 'same' });
    expect(headlineOf(world({ places: [place(ROME), place(LIS, 'someday')] }))).toEqual({ kind: 'counts', cities: 1, someday: 1 });
  });
  it('says together only while the visit is under way, and does not count it yet', () => {
    expect(headlineOf(world({ trip: trip(true, LIS), places: [place(ROME)] }))).toEqual({ kind: 'together', place: 'Lisbon', cities: 1, someday: 0 });
    expect(headlineOf(world({ trip: trip(true, null, 'Grandma’s') }))).toMatchObject({ kind: 'together', place: 'Grandma’s' });
    expect(headlineOf(world({ trip: trip(false, LIS) }))).toEqual({ kind: 'empty' });
  });
  it('handles months', () => {
    expect(monthText('2026-05-01')).toBe('May 2026');
    expect(monthText(null)).toBeNull();
    const now = new Date(2026, 11, 24);
    expect(thisMonth(now)).toBe('2026-12-01');
    expect(shiftMonth('2026-12-01', 1, now)).toBe('2026-12-01');
    expect(shiftMonth('2026-01-01', -1, now)).toBe('2025-12-01');
    expect(shiftMonth('1970-01-01', -1, now)).toBe('1970-01-01');
  });
  it('suggests a visit’s city for a memory, only when there is one answer', () => {
    const w = world({ places: [place(LIS, 'been', '2026-03-01', { visit_id: 'v1' }), place(ROME, 'been', '2026-03-01')], trip: trip(true, ROME) });
    expect(cityForDay(w, '2026-03-14', '2026-12-24')).toMatchObject({ city: { label: 'Lisbon' }, month: '2026-03-01' });
    expect(cityForDay(w, '2026-12-24', '2026-12-24')).toMatchObject({ city: { label: 'Rome' }, month: null });
    expect(cityForDay(w, '2026-04-14', '2026-12-24')).toBeNull();
    const two = world({ places: [place(LIS, 'been', '2026-03-01', { visit_id: 'v1' }), place(ROME, 'been', '2026-03-01', { visit_id: 'v2' })] });
    expect(cityForDay(two, '2026-03-14', '2026-12-24')).toBeNull();
  });
  it('lists photos without a place, also when their place was taken off', () => {
    const p = place(ROME);
    const photo = (id: string, place_id: string | null) => ({ id, storage_path: null, caption: null, milestone_date: null, created_at: '', place_id });
    expect(loosePhotos([photo('a', null), photo('b', p.id), photo('c', 'gone')], world({ places: [p] })).map((m) => m.id)).toEqual(['a', 'c']);
  });
  it('counts free photos', () => {
    expect(photosLeft({ enabled: true, premium: false, photo_limit: 50, photos_used: 49 })).toBe(1);
    expect(photosLeft({ enabled: true, premium: false, photo_limit: 0, photos_used: 4 })).toBe(0);
    expect(photosLeft({ enabled: true, premium: true, photo_limit: null, photos_used: 400 })).toBeNull();
  });
  it('drops a saved map it cannot read', () => {
    expect(parseWorld('{')).toBeNull();
    expect(parseWorld('{"places":1}')).toBeNull();
    expect(parseWorld(JSON.stringify(world()))).toEqual(world());
  });
});

describe('the drawn map', () => {
  const size = { width: 350, height: 410 };
  const inside = (p: { x: number; y: number }) => p.x >= 0 && p.x <= size.width && p.y >= 0 && p.y <= size.height;
  const radius = (k: MarkerKind) => (k === 'been' || k === 'someday' || k === 'group' ? 15 : 24);
  it('goes the short way round', () => {
    expect(unwrap(-170, 170)).toBe(190);
    expect(midLon(170, -170)).toBe(180);
    expect(midLon(103.9, -9.1)).toBeCloseTo(47.4);
  });
  it('fits everything, also across the date line', () => {
    const sets = [[SIN, LIS], [home(5, 'Auckland', -36.8, 174.8), home(6, 'Honolulu', 21.3, -157.9)], [ROME, home(7, 'Milan', 45.5, 9.2)], [home(8, 'Reykjavik', 64.1, -21.9), home(9, 'Ushuaia', -54.8, -68.3)]];
    for (const homes of sets) {
      const v = fitView([], homes, size);
      for (const h of homes) expect(inside(toScreen(v, h))).toBe(true);
    }
    const pacific = fitView([], sets[1], size);
    expect(pacific.scale).toBeGreaterThan(4); // a close view, not the whole world
    const alone = fitView([home(5, 'Auckland', -36.8, 174.8), home(6, 'Honolulu', 21.3, -157.9)], [], size);
    expect(alone.scale).toBeGreaterThan(4);
    expect(fitView([], [], size).scale).toBeCloseTo(350 / 360);
  });
  it('keeps two homes in one region apart, with a line', () => {
    const s = buildScene({ mine: home(1, 'A', 52.4, 4.9), theirs: home(2, 'B', 52.1, 5.1), pins: [], together: null, size });
    const [a, b] = s.markers;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(51.9);
    expect(s.line).toMatch(/^M[\d.]+ [\d.]+Q/);
  });
  it('one pin and no line in the same city, or together', () => {
    const same = buildScene({ mine: SIN, theirs: SIN, pins: [], together: null, size });
    expect(same.markers.map((m) => m.kind)).toEqual(['both']);
    const together = buildScene({ mine: SIN, theirs: LIS, pins: [], together: ROME, size });
    expect(together.markers.map((m) => m.kind)).toEqual(['together']);
    expect(same.line ?? together.line).toBeNull();
  });
  it('joins pins a finger cannot tell apart', () => {
    const pins = pinsOf([place(ROME), place(home(10, 'Tivoli', 41.96, 12.8)), place(LIS, 'someday'), place(home(11, 'Dubai', 25.1, 55.3))]);
    const s = buildScene({ mine: SIN, theirs: LIS, pins, together: null, size });
    const kinds = Object.fromEntries(s.markers.map((m) => [m.key, [m.kind, m.pins.length]]));
    expect(kinds).toEqual({ me: ['me', 0], them: ['them', 1], '3:been': ['group', 2], '11:been': ['been', 1] });
    for (const a of s.markers) for (const b of s.markers) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(39.9);
  });
  it('labels stay in the frame and never overlap', () => {
    const pins = pinsOf([place(ROME), place(home(11, 'Tokyo', 35.7, 139.7)), place(home(12, 'San Cristóbal de las Casas', 16.7, -92.6)), place(home(13, 'Cairo', 30, 31.2), 'someday')]);
    for (const scale of [1, 2]) {
      const s = buildScene({ mine: SIN, theirs: LIS, pins, together: null, size });
      const labels = placeLabels(s.markers, size, radius, scale);
      expect(labels.map((l) => l.text)).toEqual(expect.arrayContaining(['Singapore', 'Lisbon']));
      labels.forEach((a, i) => {
        expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= size.width && a.y + a.height <= size.height).toBe(true);
        labels.slice(i + 1).forEach((b) => expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false));
      });
    }
  });
  // QA-P2-361 (approved 2026-12-30, Figma 02 · L row 7): home labels start with who lives there.
  it('home labels start with the name, and the city shortens first', () => {
    const names = { me: 'You', them: 'Mika', both: 'You both' };
    const s = buildScene({ mine: SIN, theirs: LIS, pins: [], together: null, size });
    const byKey = Object.fromEntries(placeLabels(s.markers, size, radius, 1, names).map((l) => [l.key, l]));
    expect([byKey.me.name, byKey.me.text]).toEqual(['You', 'Singapore']);
    expect([byKey.them.name, byKey.them.text]).toEqual(['Mika', 'Lisbon']);
    const same = buildScene({ mine: SIN, theirs: SIN, pins: [], together: null, size });
    expect(placeLabels(same.markers, size, radius, 1, names).map((l) => [l.name, l.text])).toEqual([['You both', 'Singapore']]);
    // a long name at the largest text: the name stays whole, the city gets an ellipsis or goes
    const long = placeLabels(s.markers, size, radius, 1.6, { me: 'You', them: 'Alexandra-Marguerite' });
    const them = long.find((l) => l.key === 'them');
    expect(them?.name).toBe('Alexandra-Marguerite');
    expect(them?.text === '' || them?.text.endsWith('…') || them?.text === 'Lisbon').toBe(true);
    for (const l of long) expect(l.x >= 0 && l.x + l.width <= size.width).toBe(true);
    // no names given: the city alone, as before
    expect(placeLabels(s.markers, size, radius, 1).every((l) => l.name === undefined)).toBe(true);
  });
  it('reads the land and draws only what shows', () => {
    expect(decodeRing('_ibE_seK')).toHaveLength(2);
    const rings = readLand(land);
    expect(rings.length).toBeGreaterThan(1000);
    for (const r of rings) expect(r.x0 >= -180.1 && r.x1 <= 180.1 && r.p.every(Number.isFinite)).toBe(true);
    const wide = landPath(rings, fitView([], [], size));
    const close = landPath(rings, fitView([ROME], [], size));
    expect(wide).toMatch(/^M-?[\d.]+ /);
    expect(wide.length).toBeLessThan(80_000);
    expect(close.length).toBeLessThan(60_000);
    expect(close).not.toContain('NaN');
    // Rome is on land, the sea south of it is not
    const at = (lat: number, lon: number) => {
      let odd = false;
      const y = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180 / Math.PI;
      for (const { p } of rings) for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        if ((p[i + 1] > y) !== (p[j + 1] > y) && lon < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) odd = !odd;
      }
      return odd;
    };
    expect([at(42.2, 13), at(39.5, 12), at(1.9, 103.3), at(38.8, -8.5), at(0, -30)]).toEqual([true, false, true, true, false]);
  });
});

describe('distance in the list', () => {
  const home = (city_id: number, lat: number, lon: number) => ({ city_id, label: 'X', region: null, lat, lon });
  const w = (mine: unknown, theirs: unknown) => ({ mine, theirs, places: [], trip: null, visits_without_city: [] }) as never;
  const lisbon = home(1, 38.7, -9.1); const singapore = home(2, 1.3, 103.9);
  const rome = { city_id: 3, lat: 41.89, lon: 12.48 };
  it('measures from the home that is closer, whoever is looking', () => {
    expect(nearerHome(w(lisbon, singapore), rome)).toMatchObject({ whose: 'mine' });
    expect(nearerHome(w(singapore, lisbon), rome)).toMatchObject({ whose: 'theirs' });
    expect(Math.round(nearerHome(w(singapore, lisbon), rome)!.km / 100)).toBe(19);
  });
  it('says nothing in a home city or without homes', () => {
    expect(nearerHome(w(lisbon, singapore), { ...rome, city_id: 2 })).toBeNull();
    expect(nearerHome(w(null, null), rome)).toBeNull();
    expect(nearerHome(w(null, singapore), rome)).toMatchObject({ whose: 'theirs' });
  });
});
