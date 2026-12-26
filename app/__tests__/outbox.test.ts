import { Outbox, backoffMs, MAX_ATTEMPTS, NO_SESSION, OutboxSendError, DEAD_KEEP_MS } from '../src/sync/outbox';
import { FakeDb } from './helpers/fakeOutboxDb';
import { classifySendError, throwForError } from '../src/sync/outboxErrors';
import { promptResponseId, localDayKey } from '../src/lib/promptId';

{ // outbox
const U = () => 'u1';

test('backoff is 2^n seconds capped at 5 min', () => {
  expect([1, 2, 3, 4].map(backoffMs)).toEqual([2000, 4000, 8000, 16000]);
  expect(backoffMs(8)).toBe(256_000);
  expect(backoffMs(9)).toBe(300_000);
  expect(backoffMs(50)).toBe(300_000);
});

test('flush sends FIFO, marks done, and is idempotent on id', async () => {
  const db = new FakeDb(); let t = 1000; const sent: string[] = [];
  const ob = new Outbox(db, async (_op, payload) => { sent.push(payload.n); }, () => t, U);
  await ob.init();
  const id = await ob.enqueue('insert', { n: 'a' }); t++;
  await ob.enqueue('insert', { n: 'b' }, id); // same id: ignored
  await ob.enqueue('insert', { n: 'c' });
  expect(await ob.pendingCount()).toBe(2);
  expect(await ob.flush()).toEqual({ sent: 2, failed: 0 });
  expect(sent).toEqual(['a', 'c']);
});

test('failure schedules retry with backoff and blocks later rows of same entity', async () => {
  const db = new FakeDb(); let t = 0; let fail = true; const sent: string[] = [];
  const ob = new Outbox(db, async (_o, p) => { if (fail && p.n === 'a') throw new Error('net'); sent.push(p.n); }, () => t, U);
  await ob.enqueue('insert', { n: 'a', entity: 'x' }); t = 1;
  await ob.enqueue('insert', { n: 'b', entity: 'x' });
  await ob.enqueue('insert', { n: 'z', entity: 'other' });
  t = 10;
  expect(await ob.flush()).toEqual({ sent: 1, failed: 1 }); // z sent, b blocked behind a
  expect(db.rows.find((r) => JSON.parse(r.payload_json).n === 'a')!.next_attempt_at).toBe(10 + 2000);
  t = 500; expect(await ob.flush()).toEqual({ sent: 0, failed: 0 }); // not due yet
  fail = false; t = 3000;
  expect(await ob.flush()).toEqual({ sent: 2, failed: 0 });
  expect(sent).toEqual(['z', 'a', 'b']);
});

test('dead-letters after MAX_ATTEMPTS', async () => {
  const db = new FakeDb(); let t = 0;
  const ob = new Outbox(db, async () => { throw new Error('x'); }, () => t, U);
  await ob.enqueue('insert', { n: 1 });
  for (let i = 0; i < MAX_ATTEMPTS; i++) { t += 10 * 60_000; await ob.flush(); }
  expect(db.rows[0].status).toBe('dead');
});

test('without a usable session nothing is counted against the rows, and they go out as soon as there is one', async () => {
  const db = new FakeDb(); let t = 0; let online = false; const sent: string[] = [];
  const ob = new Outbox(db, async (_o, p) => { if (!online) throw new Error(NO_SESSION); sent.push(p.n); }, () => t, U);
  await ob.enqueue('insert', { n: 'a' }); t++;
  await ob.enqueue('insert', { n: 'b' });
  for (let i = 0; i < MAX_ATTEMPTS + 3; i++) { t += 10 * 60_000; await ob.flush(); }
  expect(db.rows.map((r) => [r.status, r.attempts])).toEqual([['pending', 0], ['pending', 0]]);
  online = true;
  await ob.flush(); // same moment: no waiting time left over
  expect(sent).toEqual(['a', 'b']);
});
}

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
