import { readFileSync } from 'fs';
import { join } from 'path';
import { FEATURE_COPY } from '../src/lib/proLogic';

// The screen pulls in native modules, so read the PERKS tiles from source instead of importing it.
const src = readFileSync(join(__dirname, '../app/paywall.tsx'), 'utf8');
const block = src.slice(src.indexOf('const PERKS'), src.indexOf('const TINT'));
const titles = [...block.matchAll(/\['([^']+)',\s*'[^']+',\s*'[a-z]+'\]/g)].map((m) => m[1]);

test('paywall perks include the Phase 2 tiles and fill full grid rows', () => {
  expect(titles).toContain('More games');
  expect(titles).toContain('Listening extras');
  expect(titles).toHaveLength(8);
  expect(titles.length % 2).toBe(0);
});

test('generic Pro sheet lists the Phase 2 bullets', () => {
  const b = FEATURE_COPY.generic.bullets;
  expect(b).toHaveLength(4);
  expect(b[1]).toMatch(/Remember us\?/);
});
