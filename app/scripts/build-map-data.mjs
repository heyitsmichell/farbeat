// Builds the two offline files behind "Our world". Run by hand, only when the sources change:
//   node scripts/build-map-data.mjs <folder with the downloads>
// Sources (put them, unzipped, in one folder outside the repo):
//   ne_50m_land.geojson   Natural Earth 1:50m land, v5.1.2, public domain
//                         https://github.com/nvkelso/natural-earth-vector/tree/v5.1.2/geojson
//   cities5000.txt, admin1CodesASCII.txt, countryInfo.txt
//                         GeoNames, CC BY 4.0, https://download.geonames.org/export/dump/
// Changes made to them (CC BY asks us to say so): fewer columns, positions cut to 0.01 degree, parts of cities left out,
// coastlines simplified, Antarctica and very small islands left out. The credit is in Settings, Open source licences.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = process.argv[2];
if (!src) throw new Error('Say which folder holds the downloads.');
const out = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(src, f), 'utf8');

// ---------------------------------------------------------------- land
const TOL = 0.035; // degrees
const MIN_AREA = 0.004; // square degrees: about 7 by 7 km
/** Douglas-Peucker on an open line, without recursion. */
function simplify(p) {
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const todo = [[0, p.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop();
    const [ax, ay] = p[a];
    const dx = p[b][0] - ax;
    const dy = p[b][1] - ay;
    const len = dx * dx + dy * dy;
    let far = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const t = len ? Math.max(0, Math.min(1, ((p[i][0] - ax) * dx + (p[i][1] - ay) * dy) / len)) : 0;
      const d = Math.hypot(p[i][0] - ax - t * dx, p[i][1] - ay - t * dy);
      if (d > far) [far, at] = [d, i];
    }
    if (far > TOL) {
      keep[at] = 1;
      todo.push([a, at], [at, b]);
    }
  }
  return p.filter((_, i) => keep[i]);
}
const area = (p) => Math.abs(p.reduce((s, [x, y], i) => s + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0) / 2);
/** Google's polyline text, two decimals. */
function encode(points) {
  let px = 0;
  let py = 0;
  let s = '';
  const put = (d) => {
    let v = d < 0 ? ~(d << 1) : d << 1;
    while (v >= 32) {
      s += String.fromCharCode((32 | (v & 31)) + 63);
      v >>= 5;
    }
    s += String.fromCharCode(v + 63);
  };
  for (const [x, y] of points) {
    const ix = Math.round(x * 100);
    const iy = Math.round(y * 100);
    put(ix - px);
    put(iy - py);
    [px, py] = [ix, iy];
  }
  return s;
}
const rings = [];
let points = 0;
for (const f of JSON.parse(read('ne_50m_land.geojson')).features) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const poly of polys) {
    if (Math.max(...poly[0].map((q) => q[1])) < -60) continue; // Antarctica
    for (const ring of poly) {
      const open = ring.slice(0, -1);
      if (area(open) < MIN_AREA) continue;
      // cut at the two farthest points, so a closed ring simplifies like two lines
      let far = 0;
      let at = 1;
      open.forEach((q, i) => {
        const d = Math.hypot(q[0] - open[0][0], q[1] - open[0][1]);
        if (d > far) [far, at] = [d, i];
      });
      const line = [...simplify(open.slice(0, at + 1)).slice(0, -1), ...simplify([...open.slice(at), open[0]]).slice(0, -1)];
      if (line.length < 3) continue;
      points += line.length;
      // land cut at the date line reaches a little past it, so copies side by side leave no seam
      rings.push([area(line), encode(line.map(([x, y]) => [Math.abs(x) > 179.99 ? Math.sign(x) * 180.06 : x, y]))]);
    }
  }
}
rings.sort((a, b) => b[0] - a[0]);
const land = JSON.stringify(rings.map((r) => r[1]));
writeFileSync(join(out, 'src/data/land.json'), `${land}\n`);
console.log(`land: ${rings.length} shapes, ${points} points, ${land.length} bytes`);

// ---------------------------------------------------------------- cities
const rows = (f) => read(f).split(/\r?\n/).filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t'));
const country = new Map(rows('countryInfo.txt').map((r) => [r[0], r[4]]));
const admin = new Map(rows('admin1CodesASCII.txt').map((r) => [r[0], r[1]]));
// parts of a city, and places nobody lives in any more
const SKIP = new Set(['PPLX', 'PPLH', 'PPLQ', 'PPLW', 'PPLCH']);
/** Must match foldCity in src/lib/cities.ts. */
const fold = (s) => s.toLowerCase().replace(/['.’‘`ʻʼ]/g, '').replace(/[-\s]+/g, ' ').trim();
const regions = new Map();
const zones = new Map();
const index = (map, key) => {
  if (!map.has(key)) map.set(key, map.size);
  return map.get(key).toString(36);
};
const list = rows('cities5000.txt')
  // a borough of a million is a city to the people in it
  .filter((r) => !SKIP.has(r[7]) || (r[7] === 'PPLX' && r[8] === 'US' && Number(r[14]) >= 1_000_000))
  .filter((r) => r[1].length <= 80) // one Canadian township with ten names; the server allows 80 letters
  .sort((a, b) => Number(b[14]) - Number(a[14]) || Number(a[0]) - Number(b[0]))
  .map((r) => {
    const [id, name, ascii] = r;
    const land1 = country.get(r[8]);
    if (!land1) throw new Error(`No country ${r[8]}`);
    const part = admin.get(`${r[8]}.${r[10]}`);
    const region = part && part !== name && part !== land1 ? `${part}, ${land1}` : name === land1 ? '' : land1;
    if (region.length > 120) throw new Error(`Too long: ${region}`);
    const key = fold(ascii);
    // other spellings of bigger cities (Cologne, Bombay, Lisboa), plain letters only
    const also = Number(r[14]) < 100_000 ? [] : [...new Set(r[3].split(',').filter((a) => /^[A-Z][A-Za-z .'-]{3,24}$/.test(a)).map(fold))]
      .filter((a) => a !== key && !a.startsWith(key) && a.length > 3);
    return [Number(id).toString(36), name, key === name.toLowerCase() && !also.length ? '' : [key, ...also].join('|'), index(regions, region),
      Math.round(Number(r[4]) * 100), Math.round(Number(r[5]) * 100), index(zones, r[17])].join('\t');
  });
// one text file: regions, then time zones, then a city per line, biggest first
const text = [[...regions.keys()].join('\t'), [...zones.keys()].join('\t'), ...list].join('\n');
writeFileSync(join(out, 'assets/map/cities.db'), text);
console.log(`cities: ${list.length}, ${regions.size} regions, ${zones.size} zones, ${Buffer.byteLength(text)} bytes`);
