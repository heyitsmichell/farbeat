// Pure builder for Sentry.init options, kept separate so it can be unit tested.
// Session replay is deliberately not enabled: this is an intimate couples app,
// and turning it on is a later, explicit decision.
export function sentryOptions(env: { dsn?: string; isDev: boolean; channel?: string | null }) {
  return {
    dsn: env.dsn,
    enabled: !!env.dsn,
    sendDefaultPii: false,
    environment: env.isDev ? 'development' : env.channel || 'production',
    tracesSampleRate: env.isDev ? 1.0 : 0.1,
    enableLogs: true,
  };
}
