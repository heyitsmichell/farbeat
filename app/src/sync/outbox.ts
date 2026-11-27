// Offline-first outbox (doc 02 §7.2, ADR-007).
// Table: id, op, payload_json, created_at, attempts, next_attempt_at, status.
// Every mutation gets a client UUID v7 used as the server PK so replays are idempotent
// (`insert ... on conflict (id) do nothing`). Flush is FIFO per entity with exponential backoff.
import { uuidv7 } from './uuidv7';

export type OutboxStatus = 'pending' | 'done' | 'dead';
export type OutboxRow = {
  id: string; op: string; payload_json: string; created_at: number;
  attempts: number; next_attempt_at: number; status: OutboxStatus;
};

/** Minimal DB surface (subset of expo-sqlite's async API) so the logic is testable with a fake. */
export interface OutboxDb {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: (string | number | null)[]): Promise<unknown>;
  getAllAsync<T>(sql: string, ...params: (string | number | null)[]): Promise<T[]>;
}

/** Sender returns normally on success (including "already exists"); throws to trigger a retry. */
export type OutboxSender = (op: string, payload: any, id: string) => Promise<void>;

export const MAX_ATTEMPTS = 12;
export const BACKOFF_CAP_MS = 5 * 60_000;

/** 2^attempts seconds, capped at 5 minutes. attempts is the count of failures so far (>=1). */
export function backoffMs(attempts: number): number {
  const a = Math.max(0, Math.min(attempts, 30));
  return Math.min(2 ** a * 1000, BACKOFF_CAP_MS);
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY NOT NULL,
  op TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS outbox_due ON outbox(status, next_attempt_at, created_at);`;

export class Outbox {
  private flushing = false;
  constructor(private db: OutboxDb, private send: OutboxSender, private now: () => number = Date.now) {}

  async init() { await this.db.execAsync(SCHEMA); }

  /** Enqueue a mutation. Returns the client-generated id; callers should use it as the row PK in `payload`. */
  async enqueue(op: string, payload: Record<string, unknown>, id: string = uuidv7()): Promise<string> {
    const t = this.now();
    await this.db.runAsync(
      'INSERT OR IGNORE INTO outbox (id, op, payload_json, created_at, attempts, next_attempt_at, status) VALUES (?,?,?,?,0,0,?)',
      id, op, JSON.stringify({ ...payload, id }), t, 'pending',
    );
    return id;
  }

  async pendingCount(): Promise<number> {
    const r = await this.db.getAllAsync<{ n: number }>("SELECT COUNT(*) AS n FROM outbox WHERE status='pending'");
    return r[0]?.n ?? 0;
  }

  /** Entity key for FIFO ordering: payload.entity if present, else the op. */
  private entityKey(row: OutboxRow): string {
    try { return String(JSON.parse(row.payload_json).entity ?? row.op); } catch { return row.op; }
  }

  /** Flush due rows. Returns {sent, failed}. Re-entrant calls are ignored. */
  async flush(): Promise<{ sent: number; failed: number }> {
    if (this.flushing) return { sent: 0, failed: 0 };
    this.flushing = true;
    let sent = 0, failed = 0;
    try {
      const t = this.now();
      // All pending rows in FIFO order; rows not yet due still block later rows of the same entity.
      const rows = await this.db.getAllAsync<OutboxRow>(
        "SELECT * FROM outbox WHERE status='pending' ORDER BY created_at, id");
      const blocked = new Set<string>();
      for (const row of rows) {
        const key = this.entityKey(row);
        if (blocked.has(key)) continue;
        if (row.next_attempt_at > t) { blocked.add(key); continue; }
        try {
          await this.send(row.op, JSON.parse(row.payload_json), row.id);
          await this.db.runAsync("UPDATE outbox SET status='done' WHERE id=?", row.id);
          sent++;
        } catch {
          const attempts = row.attempts + 1;
          failed++;
          blocked.add(key);
          if (attempts >= MAX_ATTEMPTS) {
            await this.db.runAsync("UPDATE outbox SET status='dead', attempts=? WHERE id=?", attempts, row.id);
          } else {
            await this.db.runAsync('UPDATE outbox SET attempts=?, next_attempt_at=? WHERE id=?',
              attempts, this.now() + backoffMs(attempts), row.id);
          }
        }
      }
      await this.db.runAsync("DELETE FROM outbox WHERE status='done' AND created_at < ?", t - 86_400_000);
    } finally {
      this.flushing = false;
    }
    return { sent, failed };
  }
}
