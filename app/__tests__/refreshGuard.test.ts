// QA-P2-269: only the auth server's own answer may end the session.
import { createClient } from '@supabase/supabase-js';
import { keepSessionOnRefresh } from '../src/lib/refreshGuard';
import { loadFirstSession } from '../src/lib/firstSession';

const REFRESH = 'http://x.test/auth/v1/token?grant_type=refresh_token';
const answer = (status: number, body: string) => keepSessionOnRefresh((async () => new Response(body, { status })) as typeof fetch);
const json = '{"code":"refresh_token_not_found","message":"no"}';

it.each([[429, json], [500, json], [403, '<html>Log in to the hotel Wi-Fi</html>'], [407, ''], [404, 'proxy']])('%i %s becomes a 503', async (status, body) => {
  expect((await answer(status, body)(REFRESH)).status).toBe(503);
});

it.each([400, 401, 403])('a JSON %i passes with its body', async (status) => {
  const res = await answer(status, json)(REFRESH);
  expect(res.status).toBe(status);
  expect(await res.json()).toEqual(JSON.parse(json));
});

it('leaves every other request alone', async () => {
  expect((await answer(429, json)('http://x.test/auth/v1/token?grant_type=password')).status).toBe(429);
  expect((await answer(403, 'no')('http://x.test/rest/v1/t')).status).toBe(403);
});

// The installed auth-js, with an expired session in storage.
it.each([[429, json, true], [500, json, true], [403, '<html></html>', true], [400, json, false]])('after %i the stored session is kept: %#', async (status, body, kept) => {
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  const session = { access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id: 'u' } };
  const items = new Map([['key', JSON.stringify(session)]]);
  const client = createClient('http://x.test', 'anon', {
    global: { fetch: answer(status, body) },
    auth: { storageKey: 'key', autoRefreshToken: true, detectSessionInUrl: false, storage: { getItem: async (k) => items.get(k) ?? null, setItem: async (k, v) => { items.set(k, v); }, removeItem: async (k) => { items.delete(k); } } },
  });
  const done = jest.fn();
  loadFirstSession(() => client.auth.getSession(), async () => JSON.parse(items.get('key') ?? 'null'), done);
  await jest.advanceTimersByTimeAsync(60_000);
  await client.auth.stopAutoRefresh();
  expect(items.has('key')).toBe(kept);
  expect(done.mock.calls).toEqual([[kept ? session : null]]);
  jest.useRealTimers();
});
