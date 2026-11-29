import { Outbox, OutboxSendError, DEAD_KEEP_MS } from '../src/sync/outbox';
import { FakeDb } from './helpers/fakeOutboxDb';
import { classifySendError, throwForError } from '../src/sync/outboxErrors';
import { promptResponseId, localDayKey } from '../src/lib/promptId';
import { countdownDays } from '../src/lib/time';
import { confirmDelete, sendDeleteCode, functionErrorCode, COPY, type DeleteDeps } from '../src/lib/deleteAccountFlow';
import { withTimeout, FIRST_ATTEMPT_MS, REQUEST_TIMEOUT_MS } from '../src/lib/fetchTimeout';

describe('outbox (C-02, C-04, B-01)', () => {
  test('a flush during a flush joins it instead of returning zeros', async () => {
    const db = new FakeDb(); let release!: () => void; const sent: string[] = [];
    const ob = new Outbox(db, (_o, p) => new Promise<void>((res) => { release = () => { sent.push(p.n); res(); }; }), () => 0, () => 'u1');
    await ob.enqueue('insert', { n: 'a' });
    const first = ob.flush();
    await new Promise((r) => setImmediate(r));
    const second = ob.flush();
    release();
    const r1 = await first, r2 = await second;
    expect(r1).toEqual(r2);
    expect(r1.sent).toBe(1);
  });

  test('a hung send times out as a transient failure and the row stays pending', async () => {
    const db = new FakeDb();
    const ob = new Outbox(db, () => new Promise<void>(() => {}), () => 0, () => 'u1', { sendTimeoutMs: 20 });
    await ob.enqueue('insert', { n: 'a' });
    expect(await ob.flush()).toEqual({ sent: 0, failed: 1 });
    expect(db.rows[0].status).toBe('pending');
    expect(db.rows[0].attempts).toBe(1);
  });

  test('permanent errors go dead at once, notify onDead, and do not block the entity', async () => {
    const db = new FakeDb(); const dead: number[] = []; const sent: string[] = [];
    const ob = new Outbox(db, async (_o, p) => { if (p.n === 'bad') throw new OutboxSendError('no', true, '42501'); sent.push(p.n); }, () => 10, () => 'u1', { onDead: (n) => dead.push(n) });
    await ob.enqueue('insert', { n: 'bad', entity: 'x' });
    await ob.enqueue('insert', { n: 'ok', entity: 'x' });
    await ob.flush();
    expect(db.rows.find((r) => JSON.parse(r.payload_json).n === 'bad')!.status).toBe('dead');
    expect(sent).toEqual(['ok']);
    expect(dead).toEqual([1]);
  });

  test('dead rows older than 7 days are pruned', async () => {
    const db = new FakeDb(); let t = 1000;
    const ob = new Outbox(db, async () => { throw new OutboxSendError('no', true); }, () => t, () => 'u1');
    await ob.enqueue('insert', { n: 1 });
    await ob.flush();
    expect(db.rows).toHaveLength(1);
    t += DEAD_KEEP_MS + 5000;
    await ob.flush();
    expect(db.rows).toHaveLength(0);
  });

  test('flush only sends the signed-in user rows; wipe and purgeForeign clear others', async () => {
    const db = new FakeDb(); let user: string | null = 'A'; const sent: string[] = [];
    const ob = new Outbox(db, async (_o, p) => { sent.push(p.n); }, () => 0, () => user);
    await ob.enqueue('insert', { n: 'a1' });
    user = 'B';
    await ob.enqueue('insert', { n: 'b1' });
    await ob.flush();
    expect(sent).toEqual(['b1']);
    user = null;
    expect(await ob.flush()).toEqual({ sent: 0, failed: 0 });
    await expect(ob.enqueue('insert', { n: 'x' })).rejects.toThrow();
    user = 'B';
    await ob.purgeForeign('B');
    expect(db.rows.every((r) => r.user_id === 'B')).toBe(true);
    await ob.wipe();
    expect(db.rows).toHaveLength(0);
  });

  test('init migrates an old table: ALTER is safe when the column exists, legacy rows get an owner from the payload', async () => {
    const db = new FakeDb(); db.hasUserColumn = true;
    db.rows.push({ id: 'old', op: 'insert', payload_json: JSON.stringify({ user_id: 'A' }), created_at: 1, attempts: 0, next_attempt_at: 0, status: 'pending', user_id: null });
    await new Outbox(db, async () => {}, () => 0, () => 'A').init();
    expect(db.migrations.some((m) => m.startsWith('ALTER TABLE outbox ADD COLUMN user_id'))).toBe(true);
    expect(db.rows[0].user_id).toBe('A');
  });
});

describe('sender error classification (C-04)', () => {
  test.each([
    [{ code: '23505' }, undefined, 'success'],
    [{ code: '42501' }, 403, 'permanent'],
    [{ code: '22P02' }, 400, 'permanent'],
    [{ code: 'P0001', message: 'NOT_PAIRED' }, 400, 'permanent'],
    [{ code: 'P0001', message: 'INVALID_SESSION' }, 400, 'permanent'],
    [{ code: 'P0001', message: 'RATE_LIMITED' }, 400, 'permanent'],
    [{ code: 'P0001', message: 'INVALID_PATTERN' }, 400, 'permanent'],
    [{ code: 'P0001', message: 'something odd' }, 500, 'transient'],
    [{ message: 'x' }, 404, 'permanent'],
    [{ message: 'x' }, 408, 'transient'],
    [{ message: 'x' }, 429, 'transient'],
    [{ message: 'x' }, 401, 'transient'],
    [{ message: 'x' }, 503, 'transient'],
    [{ message: 'Network request failed' }, 0, 'transient'],
  ])('%j status %s -> %s', (err, status, want) => { expect(classifySendError(err as any, status as any)).toBe(want); });

  test('throwForError: 23505 returns, permanent flag set on the typed error', () => {
    expect(() => throwForError({ code: '23505', message: 'dup' }, 409)).not.toThrow();
    try { throwForError({ code: '42501', message: 'denied' }, 403); throw new Error('no'); } catch (e: any) { expect(e.permanent).toBe(true); }
    try { throwForError({ message: 'down' }, 503); throw new Error('no'); } catch (e: any) { expect(e.permanent).toBe(false); }
  });
});

describe('prompt answer id (C-03) and day key (C-22)', () => {
  test('deterministic, uuid-shaped, differs per prompt and user', () => {
    const a = promptResponseId('cp-1', 'u-1');
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(promptResponseId('cp-1', 'u-1')).toBe(a);
    expect(promptResponseId('cp-2', 'u-1')).not.toBe(a);
    expect(promptResponseId('cp-1', 'u-2')).not.toBe(a);
  });
  test('enqueueing the same answer twice leaves one row', async () => {
    const db = new FakeDb(); const ob = new Outbox(db, async () => {}, () => 0, () => 'u-1');
    const id = promptResponseId('cp-1', 'u-1');
    await ob.enqueue('insert', { n: 1 }, id); await ob.enqueue('insert', { n: 2 }, id);
    expect(db.rows).toHaveLength(1);
  });
  test('localDayKey', () => { expect(localDayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05'); });
});

describe('countdownDays is calendar days (C-11)', () => {
  test('arrival day is 0 even hours before landing; next day is 1', () => {
    expect(countdownDays(new Date(2026, 2, 13, 0, 5), new Date(2026, 2, 13, 22, 0))).toBe(0);
    expect(countdownDays(new Date(2026, 2, 12, 23, 59), new Date(2026, 2, 13, 0, 1))).toBe(1);
    expect(countdownDays(new Date(2026, 2, 1, 12), new Date(2026, 2, 13, 3))).toBe(12);
  });
  test('past and none', () => {
    expect(countdownDays(new Date(2026, 2, 14), new Date(2026, 2, 13))).toBe(0);
    expect(countdownDays(new Date(), null)).toBeNull();
  });
  test('stays whole across DST changes (US spring forward 2026-03-08, fall back 2026-11-01)', () => {
    expect(countdownDays(new Date(2026, 2, 7, 23), new Date(2026, 2, 9, 1))).toBe(2);
    expect(countdownDays(new Date(2026, 9, 31, 22), new Date(2026, 10, 2, 8))).toBe(2);
  });
});

describe('delete account re-auth flow (A-07)', () => {
  const mk = (o: Partial<DeleteDeps> = {}): DeleteDeps & { calls: string[] } => {
    const calls: string[] = [];
    return Object.assign({
      sendCode: async () => { calls.push('send'); return { error: null }; },
      verifyCode: async () => { calls.push('verify'); return { error: null }; },
      deleteAccount: async () => { calls.push('delete'); return { error: null }; },
      isReauthRequired: async () => false,
    }, o, { calls });
  };
  test('happy path: verify then delete', async () => {
    const d = mk();
    expect(await confirmDelete('a@b.c', '123456', d)).toEqual({ kind: 'deleted' });
    expect(d.calls).toEqual(['verify', 'delete']);
  });
  test('wrong code never calls delete', async () => {
    const d = mk({ verifyCode: async () => ({ error: { message: 'Token has expired or is invalid' } }) });
    expect(await confirmDelete('a@b.c', '000000', d)).toEqual({ kind: 'wrong_code' });
    expect(d.calls).toEqual([]);
  });
  test('reauth_required resends a code', async () => {
    const d = mk({ deleteAccount: async () => ({ error: new Error('403') }), isReauthRequired: async () => true });
    expect(await confirmDelete('a@b.c', '123456', d)).toEqual({ kind: 'reauth', resent: true });
    expect(d.calls).toEqual(['verify', 'send']);
  });
  test('other delete errors surface', async () => {
    const e = new Error('boom');
    const r = await confirmDelete('a@b.c', '123456', mk({ deleteAccount: async () => ({ error: e }) }));
    expect(r).toEqual({ kind: 'error', error: e });
  });
  test('send: rate limit still lets them enter the code; other errors fail', async () => {
    expect(await sendDeleteCode('a@b.c', mk())).toEqual({ ok: true });
    expect(await sendDeleteCode('a@b.c', mk({ sendCode: async () => ({ error: { status: 429, message: 'rate limit' } }) }))).toEqual({ ok: true });
    expect((await sendDeleteCode('a@b.c', mk({ sendCode: async () => ({ error: { message: 'smtp down' } }) }))).ok).toBe(false);
  });
  test('functionErrorCode reads the body, copy is plain', async () => {
    expect(await functionErrorCode({ context: { json: async () => ({ error: 'reauth_required' }) } })).toBe('reauth_required');
    expect(await functionErrorCode(new Error('x'))).toBeNull();
    expect(COPY.sent('a@b.c')).toBe('To keep your account safe, we sent a code to a@b.c. Enter it to delete your account.');
  });
});

describe('request timeout (C-02)', () => {
  test('adds an abort signal when none is given', async () => {
    let seen: AbortSignal | undefined;
    const f = withTimeout((async (_i: any, init?: RequestInit) => { seen = init?.signal ?? undefined; return new Response('ok'); }) as any, 50);
    await f('http://x');
    expect(seen).toBeDefined();
    expect(seen!.aborted).toBe(false);
  });
  test('aborts a hung request', async () => {
    const f = withTimeout(((_i: any, init?: RequestInit) => new Promise((_r, rej) => { init!.signal!.addEventListener('abort', () => rej(new Error('aborted'))); })) as any, 20);
    await expect(f('http://x')).rejects.toThrow('aborted');
  });
  test('keeps a caller signal untouched', async () => {
    const mine = new AbortController(); let seen: any;
    await withTimeout((async (_i: any, init?: RequestInit) => { seen = init?.signal; return new Response('ok'); }) as any)('http://x', { signal: mine.signal });
    expect(seen).toBe(mine.signal);
  });
});

describe('first-attempt timeout + retry (RT2-iOS-01)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const hang = (_i: any, init?: RequestInit) => new Promise<Response>((_r, rej) => { init!.signal!.addEventListener('abort', () => rej(new Error('aborted'))); });
  test('GET times out at 8 s then succeeds on retry', async () => {
    const base = jest.fn().mockImplementationOnce(hang).mockResolvedValueOnce(new Response('ok'));
    const p = withTimeout(base as any)('http://x');
    await jest.advanceTimersByTimeAsync(FIRST_ATTEMPT_MS);
    expect((await p).status).toBe(200);
    expect(base).toHaveBeenCalledTimes(2);
  });
  test('PATCH network error then success', async () => {
    const base = jest.fn().mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValueOnce(new Response('ok'));
    const r = await withTimeout(base as any)('http://x', { method: 'PATCH', body: '{}' });
    expect(r.status).toBe(200);
    expect(base).toHaveBeenCalledTimes(2);
  });
  test('retry uses the full timeout then rejects', async () => {
    const base = jest.fn().mockImplementation(hang);
    const out = withTimeout(base as any)('http://x').catch((e) => e);
    await jest.advanceTimersByTimeAsync(FIRST_ATTEMPT_MS);
    expect(base).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(((await out) as Error).message).toBe('aborted');
  });
  test('POST is a single attempt', async () => {
    const base = jest.fn().mockImplementation(hang);
    const out = withTimeout(base as any)('http://x', { method: 'POST', body: '{}' }).catch((e) => e);
    await jest.advanceTimersByTimeAsync(FIRST_ATTEMPT_MS + 100);
    expect(base).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    expect(((await out) as Error).message).toBe('aborted');
    expect(base).toHaveBeenCalledTimes(1);
  });
  test('caller signal bypasses the wrapper', async () => {
    const mine = new AbortController(); const base = jest.fn().mockResolvedValue(new Response('ok'));
    await withTimeout(base as any)('http://x', { signal: mine.signal });
    expect(base.mock.calls[0][1].signal).toBe(mine.signal);
  });
  test('HTTP 500 is not retried', async () => {
    const base = jest.fn().mockResolvedValue(new Response('no', { status: 500 }));
    expect((await withTimeout(base as any)('http://x', { method: 'PATCH', body: '{}' })).status).toBe(500);
    expect(base).toHaveBeenCalledTimes(1);
  });
});
