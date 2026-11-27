import { Outbox, backoffMs, MAX_ATTEMPTS, type OutboxDb, type OutboxRow } from '../src/sync/outbox';

class FakeDb implements OutboxDb {
  rows: OutboxRow[] = [];
  async execAsync() {}
  async runAsync(sql: string, ...p: any[]) {
    if (sql.startsWith('INSERT OR IGNORE')) {
      if (!this.rows.some((r) => r.id === p[0])) this.rows.push({ id: p[0], op: p[1], payload_json: p[2], created_at: p[3], attempts: 0, next_attempt_at: 0, status: p[4] });
    } else if (sql.includes("SET status='done'")) this.rows.find((r) => r.id === p[0])!.status = 'done';
    else if (sql.includes("SET status='dead'")) { const r = this.rows.find((x) => x.id === p[1])!; r.status = 'dead'; r.attempts = p[0]; }
    else if (sql.startsWith('UPDATE outbox SET attempts')) { const r = this.rows.find((x) => x.id === p[2])!; r.attempts = p[0]; r.next_attempt_at = p[1]; }
    else if (sql.startsWith('DELETE')) this.rows = this.rows.filter((r) => !(r.status === 'done' && r.created_at < p[0]));
    return {};
  }
  async getAllAsync<T>(sql: string): Promise<T[]> {
    if (sql.includes('COUNT')) return [{ n: this.rows.filter((r) => r.status === 'pending').length }] as any;
    return this.rows.filter((r) => r.status === 'pending').sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1)) as any;
  }
}

test('backoff is 2^n seconds capped at 5 min', () => {
  expect([1, 2, 3, 4].map(backoffMs)).toEqual([2000, 4000, 8000, 16000]);
  expect(backoffMs(8)).toBe(256_000);
  expect(backoffMs(9)).toBe(300_000);
  expect(backoffMs(50)).toBe(300_000);
});

test('flush sends FIFO, marks done, and is idempotent on id', async () => {
  const db = new FakeDb(); let t = 1000; const sent: string[] = [];
  const ob = new Outbox(db, async (_op, payload) => { sent.push(payload.n); }, () => t);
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
  const ob = new Outbox(db, async (_o, p) => { if (fail && p.n === 'a') throw new Error('net'); sent.push(p.n); }, () => t);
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
  const ob = new Outbox(db, async () => { throw new Error('x'); }, () => t);
  await ob.enqueue('insert', { n: 1 });
  for (let i = 0; i < MAX_ATTEMPTS; i++) { t += 10 * 60_000; await ob.flush(); }
  expect(db.rows[0].status).toBe('dead');
});
