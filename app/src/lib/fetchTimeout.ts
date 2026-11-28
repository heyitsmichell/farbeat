// C-02: every Supabase request gets a hard timeout so a dead connection cannot hang the app or the outbox.
// AbortSignal.timeout is not available in Hermes / RN, so this uses AbortController + setTimeout.
export const REQUEST_TIMEOUT_MS = 15_000;

export function withTimeout(base: typeof fetch, ms = REQUEST_TIMEOUT_MS): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    // Callers that bring their own signal (realtime, user-cancel) keep full control.
    if (init?.signal) return base(input, init);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    return base(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
  }) as typeof fetch;
}
