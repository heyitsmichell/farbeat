// auth-js deletes an expired session on any refresh error it does not call retryable. A rate limit, a server error, or an answer that is
// not from the auth server (hotel or cafe login page, proxy), says nothing about the token: hand it on as a 503, which is
// retryable. A JSON 400/401/403 (revoked or used token) passes unchanged and signs out.
export function keepSessionOnRefresh(base: typeof fetch): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await base(input, init);
    if (res.ok || !String(input).includes('auth/v1/token?grant_type=refresh_token')) return res;
    if (res.status !== 429 && res.status < 500) {
      try { await res.clone().json(); return res; } catch { /* not JSON */ }
    }
    return new Response('{"message":"refresh unavailable"}', { status: 503 });
  }) as typeof fetch;
}
