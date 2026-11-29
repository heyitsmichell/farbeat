// C-02: every Supabase request gets a hard timeout so a dead connection cannot hang the app or the outbox.
// AbortSignal.timeout is not available in Hermes / RN, so this uses AbortController + setTimeout.
// RT2-iOS-01: a stale pooled connection can hang the first write after idle. Idempotent requests therefore get a
// short first attempt and ONE retry with the full timeout. POST is never retried.
export const REQUEST_TIMEOUT_MS = 15_000;
export const FIRST_ATTEMPT_MS = 8_000;

const IDEMPOTENT = new Set(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

function replayable(body: unknown): boolean {
  if (body == null || typeof body === 'string') return true;
  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) return true;
  if (typeof ArrayBuffer !== 'undefined' && (body instanceof ArrayBuffer || ArrayBuffer.isView(body))) return true;
  return false; // ReadableStream, FormData, Blob and anything unknown: do not retry
}

export function withTimeout(base: typeof fetch, ms = REQUEST_TIMEOUT_MS): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    // Callers that bring their own signal (realtime, user-cancel) keep full control.
    if (init?.signal) return base(input, init);
    const method = (init?.method ?? (typeof input === 'object' && input && 'method' in input ? (input as Request).method : undefined) ?? 'GET').toUpperCase();
    const canRetry = IDEMPOTENT.has(method) && replayable(init?.body);

    const attempt = (timeoutMs: number) => {
      const ctrl = new AbortController();
      const state = { timedOut: false };
      const timer = setTimeout(() => { state.timedOut = true; ctrl.abort(); }, timeoutMs);
      const p = base(input, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
      return { p, state };
    };

    if (!canRetry) return attempt(ms).p;
    const first = attempt(Math.min(FIRST_ATTEMPT_MS, ms));
    return first.p.catch((e) => {
      if (first.state.timedOut || e instanceof TypeError) return attempt(ms).p;
      throw e;
    });
  }) as typeof fetch;
}
