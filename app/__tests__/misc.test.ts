import { sentryOptions } from '../src/lib/sentryConfig';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import palette from '../src/theme/palette.json';
import { colors } from '../src/theme/tokens';
import { uuidv7, uuidv7Timestamp, __resetUuidv7ForTests } from '../src/sync/uuidv7';

describe('sentryOptions', () => {
  it('uses development settings in dev', () => {
    const o = sentryOptions({ dsn: 'https://k@o1.ingest.de.sentry.io/1', isDev: true, channel: 'preview' });
    expect(o.environment).toBe('development');
    expect(o.tracesSampleRate).toBe(1.0);
    expect(o.enabled).toBe(true);
    expect(o.sendDefaultPii).toBe(false);
    expect(o.enableLogs).toBe(true);
  });
  it('uses the update channel outside dev', () => {
    expect(sentryOptions({ dsn: 'x', isDev: false, channel: 'preview' }).environment).toBe('preview');
    const p = sentryOptions({ dsn: 'x', isDev: false, channel: 'production' });
    expect(p.environment).toBe('production');
    expect(p.tracesSampleRate).toBe(0.1);
  });
  it('falls back to production when channel is null', () => {
    expect(sentryOptions({ dsn: 'x', isDev: false, channel: null }).environment).toBe('production');
  });
  it('disables Sentry without a dsn and has no replay', () => {
    const o = sentryOptions({ isDev: false });
    expect(o.enabled).toBe(false);
    expect(o).not.toHaveProperty('replaysSessionSampleRate');
  });
});

test('check-contrast script passes (all text pairs >= 4.5:1 in light, dark, midnight)', () => {
  const r = spawnSync(process.execPath, [join(__dirname, '..', 'scripts', 'check-contrast.mjs')], { encoding: 'utf8' });
  expect(r.stdout).toContain('All pairs');
  expect(r.status).toBe(0);
});

test('tokens.ts exposes the palette for every mode', () => {
  expect(colors.light).toEqual(palette.light);
  expect(colors.oled.bg).toBe('#000000');
});

beforeEach(() => __resetUuidv7ForTests());

test('format: version 7, variant 10', () => {
  const id = uuidv7();
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
test('embeds timestamp', () => {
  expect(uuidv7Timestamp(uuidv7(1_700_000_000_123))).toBe(1_700_000_000_123);
});
test('lexicographic order follows generation order, even within the same ms', () => {
  const ids = [uuidv7(5_000_000_000_000), uuidv7(5_000_000_000_000), uuidv7(5_000_000_000_000), uuidv7(5_000_000_000_001), uuidv7(5_000_000_100_000)];
  expect([...ids].sort()).toEqual(ids);
  expect(new Set(ids).size).toBe(ids.length);
});
test('clock going backwards keeps monotonic order', () => {
  const a = uuidv7(6_000_000_000_000); const b = uuidv7(5_999_999_999_000);
  expect(b > a).toBe(true);
});
