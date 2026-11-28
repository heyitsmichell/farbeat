import { Outbox, backoffMs, MAX_ATTEMPTS } from '../src/sync/outbox';
import { FakeDb } from './helpers/fakeOutboxDb';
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
