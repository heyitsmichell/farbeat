import { sentryOptions } from '../src/lib/sentryConfig';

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
