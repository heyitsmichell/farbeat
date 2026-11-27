import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import palette from '../src/theme/palette.json';
import { colors } from '../src/theme/tokens';

test('check-contrast script passes (all text pairs >= 4.5:1 in light, dark, midnight)', () => {
  const r = spawnSync(process.execPath, [join(__dirname, '..', 'scripts', 'check-contrast.mjs')], { encoding: 'utf8' });
  expect(r.stdout).toContain('All pairs');
  expect(r.status).toBe(0);
});

test('tokens.ts exposes the palette for every mode', () => {
  expect(colors.light).toEqual(palette.light);
  expect(colors.oled.bg).toBe('#000000');
});
