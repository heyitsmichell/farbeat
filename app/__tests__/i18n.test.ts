jest.mock('../src/lib/mmkv', () => ({ prefs: { getString: jest.fn(), set: jest.fn(), getBool: jest.fn(), remove: jest.fn() }, storage: {} }));

import * as fs from 'fs';
import * as path from 'path';
import { en } from '../src/i18n/en';
import i18n, { resolveLanguage, t } from '../src/i18n';

function flat(o: Record<string, unknown>, p = ''): string[] {
  return Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [p + k] : flat(v as Record<string, unknown>, p + k + '.')));
}
const KEYS = new Set(flat(en).map((k) => k.replace(/_(zero|one|two|few|many|other)$/, '')));

const dir = path.join(__dirname, '..', 'app', 'settings');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.tsx'));
const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');

describe('settings keys', () => {
  it('has settings files to scan', () => { expect(files.length).toBeGreaterThan(10); });
  it.each(files)('%s: every key used resolves', (f) => {
    const src = read(f);
    const used = new Set<string>();
    for (const m of src.matchAll(/\bt\(\s*'([\w.]+)'/g)) used.add(m[1]);
    for (const m of src.matchAll(/'((?:settings|common)\.[\w.]+)'/g)) used.add(m[1]);
    for (const k of used) expect({ file: f, key: k, ok: KEYS.has(k) }).toEqual({ file: f, key: k, ok: true });
  });
  it('has no hard-coded JSX text left in settings screens', () => {
    for (const f of files) {
      const hits = [...read(f).matchAll(/>\s*([A-Z][A-Za-z ,'.]{6,})\s*<\//g)].map((m) => m[1]);
      expect({ file: f, hits }).toEqual({ file: f, hits: [] });
    }
  });
  it('every en value is a non-empty string without em dashes', () => {
    for (const k of flat(en)) {
      const v = i18n.t(k.replace(/_(one|other)$/, ''), { count: k.endsWith('_one') ? 1 : 2 }) as string;
      expect(v.length).toBeGreaterThan(0);
      expect(v).not.toMatch(/\u2014/);
    }
  });
});

describe('t()', () => {
  it('returns the English copy unchanged', () => {
    expect(t('settings.index.title')).toBe('Settings');
    expect(t('settings.index.language.row', { name: 'English' })).toBe('Language · English');
  });
  it('interpolates names without escaping', () => {
    expect(t('settings.index.unpair', { name: "Sam & Co's" })).toBe("Unpair from Sam & Co's");
    expect(t('settings.unpair.confirmBody', { name: 'Alex' })).toBe('Alex will see that you have left. Your shared space is deleted after 30 days.');
  });
  it('picks plural forms', () => {
    expect(i18n.t('common.dayCount', { count: 1 })).toBe('1 day');
    expect(i18n.t('common.dayCount', { count: 3 })).toBe('3 days');
  });
});

describe('language detection', () => {
  it('uses the phone language when shipped', () => { expect(resolveLanguage('system', 'en')).toBe('en'); });
  it('falls back to en for an unsupported or missing locale', () => {
    expect(resolveLanguage('system', 'de')).toBe('en');
    expect(resolveLanguage('system', null)).toBe('en');
  });
  it('honours an explicit pick', () => { expect(resolveLanguage('en', 'fr')).toBe('en'); });
});
