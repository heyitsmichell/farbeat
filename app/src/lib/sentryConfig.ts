import type { Breadcrumb, ErrorEvent, Integration, Log, Metric, SpanJSON, TransactionEvent } from '@sentry/core';
import { scrub, scrubFeedback, scrubSpan } from './sentryScrub';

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
    // Native iOS SDK: it would record request addresses by itself, past the hooks below.
    enableNetworkBreadcrumbs: false,
    enableNetworkTracking: false,
    beforeBreadcrumb: (b: Breadcrumb) => scrub(b),
    beforeSend: (e: ErrorEvent) => scrub(e),
    beforeSendTransaction: (e: TransactionEvent) => scrub(e),
    beforeSendMetric: (m: Metric) => scrub(m),
    integrations: [{ name: 'ScrubFeedback', processEvent: scrubFeedback } as Integration],
  };
}

// Set on the client after init: given to init, the React Native SDK hands these two functions on to the native SDK.
export const sentryLateHooks = {
  beforeSendLog: (l: Log) => scrub(l),
  beforeSendSpan: (s: SpanJSON) => scrubSpan(s),
};
