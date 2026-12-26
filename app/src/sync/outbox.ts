// Offline-first outbox (doc 02 §7.2, ADR-007).
// Table: id, op, payload_json, created_at, attempts, next_attempt_at, status.
// Every mutation gets a client UUID v7 used as the server PK so replays are idempotent
// (`insert ... on conflict (id) do nothing`). Flush is FIFO per entity with exponential backoff.
import { uuidv7 } from './uuidv7';

export type OutboxStatus = 'pending' | 'done' | 'dead';
export type OutboxRow = {
  id: string; op: string; payload_json: string; created_at: number;
  attempts: number; next_attempt_at: number; status: OutboxStatus; user_id?: string | null;
};

/** Minimal DB surface (subset of expo-sqlite's async API) so the logic is testable with a fake. */
export interface OutboxDb {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: (string | number | null)[]): Promise<unknown>;
  getAllAsync<T>(sql: string, ...params: (string | number | null)[]): Promise<T[]>;
}

/** Sender returns normally on success (including "already exists"); throws to trigger a retry. A thrown error with `permanent: true` is never retried (row goes dead at once). */
export type OutboxSender = (op: string, payload: any, id: string) => Promise<void>;

export const MAX_ATTEMPTS = 12;
export const NO_SESSION = 'NO_SESSION';
export const BACKOFF_CAP_MS = 5 * 60_000;
export const SEND_TIMEOUT_MS = 20_000;
export const DEAD_KEEP_MS = 7 * 86_400_000;

/** Error a sender throws; `permanent` errors will never succeed on retry (RLS denial, bad input, business rule). */
export class OutboxSendError extends Error {
  constructor(message: string, public readonly permanent: boolean, public readonly code?: string) { super(message); this.name = 'OutboxSendError'; }
}
export const isPermanentError = (e: unknown): boolean => !!e && typeof e === 'object' && (e as { permanent?: unknown }).permanent === true;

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
  status TEXT NOT NULL DEFAULT 'pending',
  user_id TEXT
);
CREATE INDEX IF NOT EXISTS outbox_due ON outbox(status, next_attempt_at, created_at);`;

/** For installs whose table predates user scoping (B-01). Safe to run when the column already exists. */
export const MIGRATE_ADD_USER = 'ALTER TABLE outbox ADD COLUMN user_id TEXT';
export const MIGRATE_BACKFILL_USER = "UPDATE outbox SET user_id = json_extract(payload_json, '$.user_id') WHERE user_id IS NULL";

export type OutboxOptions = { sendTimeoutMs?: number; onDead?: (n: number) => void };

export class Outbox {
  private inflight: Promise<{ sent: number; failed: number }> | null = null;
  private again = false;
  constructor(
    private db: OutboxDb, private send: OutboxSender, private now: () => number = Date.now,
    private getUser: () => string | null = () => null, private opts: OutboxOptions = {},
  ) {}

  async init() {
    await this.db.execAsync(SCHEMA);
    try { await this.db.execAsync(MIGRATE_ADD_USER); } catch { /* column already there */ }
    try { await this.db.runAsync(MIGRATE_BACKFILL_USER); } catch { /* old rows without an owner are dropped by purgeForeign */ }
  }

  /** Enqueue a mutation for the signed-in user. Returns the client-generated id; callers should use it as the row PK in `payload`. */
  async enqueue(op: string, payload: Record<string, unknown>, id: string = uuidv7()): Promise<string> {
    const t = this.now();
    const owner = this.getUser() ?? (typeof payload.user_id === 'string' ? payload.user_id : null);
    if (!owner) throw new Error('outbox: not signed in');
    await this.db.runAsync(
      'INSERT OR IGNORE INTO outbox (id, op, payload_json, created_at, attempts, next_attempt_at, status, user_id) VALUES (?,?,?,?,0,0,?,?)',
      id, op, JSON.stringify({ ...payload, id }), t, 'pending', owner,
    );
    return id;
  }

  async pendingCount(): Promise<number> {
    const u = this.getUser();
    if (!u) return 0;
    const r = await this.db.getAllAsync<{ n: number }>("SELECT COUNT(*) AS n FROM outbox WHERE status='pending' AND user_id=?", u);
    return r[0]?.n ?? 0;
  }

  /** Sign-out: nothing queued by this user may be sent by the next one. */
  async wipe(): Promise<void> { await this.db.runAsync('DELETE FROM outbox'); }
  /** User change / sign-in: drop rows owned by anyone else (or by nobody, from before scoping). */
  async purgeForeign(userId: string): Promise<void> { await this.db.runAsync('DELETE FROM outbox WHERE user_id IS NULL OR user_id != ?', userId); }

  /** Entity key for FIFO ordering: payload.entity if present, else the op. */
  private entityKey(row: OutboxRow): string {
    try { return String(JSON.parse(row.payload_json).entity ?? row.op); } catch { return row.op; }
  }

  private async sendWithTimeout(row: OutboxRow): Promise<void> {
    const ms = this.opts.sendTimeoutMs ?? SEND_TIMEOUT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('send timed out')), ms); });
    try { await Promise.race([this.send(row.op, JSON.parse(row.payload_json), row.id), timeout]); }
    finally { if (timer) clearTimeout(timer); }
  }

  /** Flush due rows. Returns {sent, failed}. A call during a flush joins it (and triggers one more pass for rows queued meanwhile). */
  flush(): Promise<{ sent: number; failed: number }> {
    if (this.inflight) { this.again = true; return this.inflight; }
    const run = (async () => {
      let sent = 0, failed = 0;
      do {
        this.again = false;
        const r = await this.pass();
        sent += r.sent; failed += r.failed;
      } while (this.again);
      return { sent, failed };
    })().finally(() => { this.inflight = null; });
    this.inflight = run;
    return run;
  }

  private async pass(): Promise<{ sent: number; failed: number }> {
    let sent = 0, failed = 0, newlyDead = 0;
    const user = this.getUser();
    if (!user) return { sent, failed };
    const t = this.now();
    // Only this user's pending rows, FIFO; rows not yet due still block later rows of the same entity.
    const rows = await this.db.getAllAsync<OutboxRow>(
      "SELECT * FROM outbox WHERE status='pending' AND user_id=? ORDER BY created_at, id", user);
    const blocked = new Set<string>();
    for (const row of rows) {
      if (this.getUser() !== user) break; // signed out or switched account mid-flush
      const key = this.entityKey(row);
      if (blocked.has(key)) continue;
      if (row.next_attempt_at > t) { blocked.add(key); continue; }
      try {
        await this.sendWithTimeout(row);
        await this.db.runAsync("UPDATE outbox SET status='done' WHERE id=?", row.id);
        sent++;
      } catch (e) {
        // No usable session yet (offline, or just back): not the row's fault. No attempt counted, no waiting time.
        if ((e as Error)?.message === NO_SESSION) { failed++; break; }
        const attempts = row.attempts + 1;
        failed++;
        if (isPermanentError(e) || attempts >= MAX_ATTEMPTS) {
          await this.db.runAsync("UPDATE outbox SET status='dead', attempts=? WHERE id=?", attempts, row.id);
          newlyDead++;
        } else {
          blocked.add(key);
          await this.db.runAsync('UPDATE outbox SET attempts=?, next_attempt_at=? WHERE id=?',
            attempts, this.now() + backoffMs(attempts), row.id);
        }
      }
    }
    await this.db.runAsync("DELETE FROM outbox WHERE status='done' AND created_at < ?", t - 86_400_000);
    await this.db.runAsync("DELETE FROM outbox WHERE status='dead' AND created_at < ?", t - DEAD_KEEP_MS);
    if (newlyDead > 0) { try { this.opts.onDead?.(newlyDead); } catch { /* listener must not break flushing */ } }
    return { sent, failed };
  }
}
