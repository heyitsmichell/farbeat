import { sentryLateHooks, sentryOptions } from '../src/lib/sentryConfig';
import { scrub, scrubFeedback } from '../src/lib/sentryScrub';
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

describe('sentry scrubbing', () => {
  const id = '01a2abd1-a0af-7000-8ab4-7835901f669e';
  const o = sentryOptions({ dsn: 'x', isDev: false });

  it('cleans addresses, ids, emails and invite codes', () => {
    expect(scrub(`https://p.supabase.co/rest/v1/taps?select=id&couple_id=eq.${id}&created_at=gte.2026`)).toBe('https://p.supabase.co/rest/v1/taps');
    expect(scrub(`https://p.supabase.co/storage/v1/object/photos/${id}/${id}.jpg`)).toBe('https://p.supabase.co/storage/v1/object/photos/<id>/<id>.jpg');
    expect(scrub(`subscribe failed: realtime:couple:${id}`)).toBe('subscribe failed: realtime:couple:<id>');
    expect(scrub('farbeat://code?email=a%40b.com&purpose=signup')).toBe('farbeat://code');
    expect(scrub('/(onboarding)/code?email=a@b.com#x')).toBe('/(onboarding)/code');
    expect(scrub('https://farbeat.farbeat-app.workers.dev/i/AB12CD')).toBe('https://farbeat.farbeat-app.workers.dev/i/<code>');
    expect(scrub('farbeat://i/AB12CD')).toBe('farbeat://i/<code>');
    expect(scrub('User a.b+c@mail.co.uk already exists. Why?')).toBe('User <email> already exists. Why?');
  });
  it('cleans nested data and cycles without touching the input', () => {
    const a: Record<string, unknown> = { list: [{ url: `/x/${id}?t=1`, 'http.query': '?id=1' }] };
    a.self = a;
    expect(scrub(a)).toEqual({ list: [{ url: '/x/<id>' }], self: '<cycle>' });
    expect(a.self).toBe(a);
  });
  it('keeps the fields Sentry needs', () => {
    const event = {
      type: undefined, event_id: id, release: 'app@1+2', debug_meta: { images: [{ debug_id: id }] },
      exception: { values: [{ value: `no ${id}`, stacktrace: { frames: [{ filename: `/app/${id}.js` }] } }] },
    };
    const out = o.beforeSend(event as never) as unknown as typeof event;
    expect(out.debug_meta).toEqual(event.debug_meta);
    expect(out.event_id).toBe(id);
    expect(out.exception.values[0].stacktrace.frames[0].filename).toBe(`/app/${id}.js`);
    expect(out.exception.values[0].value).toBe('no <id>');
  });
  it('keeps what a person typed in feedback and cleans the rest', () => {
    const typed = { message: `help ${id} me@x.com`, contact_email: 'me@x.com' };
    const out = scrubFeedback({ type: 'feedback', contexts: { feedback: { ...typed, url: '/a?b=1' } }, breadcrumbs: [{ message: id }] } as never) as any;
    expect(out.contexts.feedback).toEqual({ ...typed, url: '/a' });
    expect(out.breadcrumbs[0].message).toBe('<id>');
  });
  it('drops an item it cannot clean', () => {
    const bad = { span_id: 's', get message(): string { throw new Error('no'); } };
    expect(o.beforeBreadcrumb(bad)).toBeNull();
    expect(o.beforeSend(bad as never)).toBeNull();
    expect(sentryLateHooks.beforeSendLog(bad as never)).toBeNull();
    expect(sentryLateHooks.beforeSendSpan(bad as never)).toEqual({ span_id: 's', data: {} });
  });
  it('turns off native request recording', () => {
    expect(o.enableNetworkBreadcrumbs).toBe(false);
    expect(o.enableNetworkTracking).toBe(false);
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
