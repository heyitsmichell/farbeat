// Every link written in the app, its widgets and the server must open a page that exists (QA-P2-188).
import fs from 'fs';
import path from 'path';

const root = path.join(__dirname, '..');
const walk = (dir: string, ext: RegExp): string[] => !fs.existsSync(dir) ? [] : fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'build' ? [] : walk(p, ext);
  return ext.test(e.name) ? [p] : [];
});
const parts = (p: string) => p.split('/').filter((s) => s && !/^\(.*\)$/.test(s));

const pages = walk(path.join(root, 'app'), /\.tsx$/)
  .map((f) => path.relative(path.join(root, 'app'), f).replace(/\\/g, '/').replace(/\.tsx$/, ''))
  .filter((f) => !/(^|\/)[_+]/.test(f))
  .map((f) => parts(f.replace(/(^|\/)index$/, '')));

/** A ${value} or [param] in a link only fits a [param] page, or a page whose name it could be. */
export function opens(link: string): boolean {
  const want = parts(link.replace(/\$\{[^}]*\}?/g, '*').replace(/[?#].*$/, '').replace(/\*+$/, (m) => (/\/\*+$/.test(link.replace(/\$\{[^}]*\}?/g, '*')) ? m : '')));
  return pages.some((page) => page.length === want.length && page.every((seg, i) => /^\[.*\]$/.test(seg) ? want[i] !== '' : seg === want[i]));
}

type Link = { file: string; link: string };
const find = (files: string[], re: RegExp): Link[] => files.flatMap((f) =>
  [...fs.readFileSync(f, 'utf8').matchAll(re)].map((m) => ({ file: path.relative(root, f).replace(/\\/g, '/'), link: m[1] ?? '' })));

// A whole farbeat:// link, with any ${...} or \(...) in the middle of it
const DEEP = /farbeat:\/\/((?:\$\{[^}]*\}|\\\([^)]*\)|[A-Za-z0-9_\-/[\]])*(?:\$\{[^}]*\}|\\\([^)]*\)|[A-Za-z0-9_\-\]]))/g;

const code = [...walk(path.join(root, 'app'), /\.tsx?$/), ...walk(path.join(root, 'src'), /\.tsx?$/)];
// Any quoted text that looks like a page: '/word...' or '/(group)...'
const inApp = find(code, /['"`](\/(?:\([a-z]+\)|[a-z])[^'"`\s]*)['"`]/g);
const deep = find([
  ...code, ...walk(path.join(root, 'targets'), /\.swift$/), ...walk(path.join(root, 'modules'), /\.(kt|swift|ts)$/), ...walk(path.join(root, 'plugins'), /\.(js|ts|kt|swift|xml)$/),
  ...walk(path.join(root, '../supabase/migrations'), /\.sql$/), ...walk(path.join(root, '../supabase/functions'), /\.ts$/),
], DEEP).map((l) => ({ ...l, link: `/${l.link}` }));

test('the check itself knows a dead link from a live one', () => {
  expect(opens('/settings/pro')).toBe(true);
  expect(opens('/video/${v.id}')).toBe(true);
  expect(opens('/(tabs)/together')).toBe(true);
  expect(opens('/no-such-page')).toBe(false);
  const whole = [...'farbeat://video/${id}/no-such-page'.matchAll(DEEP)][0]?.[1];
  expect(whole).toBe('video/${id}/no-such-page');
  expect(opens(`/${whole}`)).toBe(false);
  expect(opens('/settings/no-such-page')).toBe(false);
});

test('every link inside the app opens a page', () => {
  expect(inApp.length).toBeGreaterThan(150);
  expect(inApp.filter((l) => !opens(l.link))).toEqual([]);
});

test('every widget, notification and server link opens a page', () => {
  expect(deep.length).toBeGreaterThan(10);
  expect(deep.filter((l) => l.link !== '/i' && !opens(l.link))).toEqual([]);
});
