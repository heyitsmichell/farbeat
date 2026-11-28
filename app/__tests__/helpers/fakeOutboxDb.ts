import type { OutboxDb, OutboxRow } from '../../src/sync/outbox';

/** In-memory stand-in for the SQL the Outbox issues. */
export class FakeDb implements OutboxDb {
  rows: OutboxRow[] = [];
  migrations: string[] = [];
  async execAsync(sql: string) { this.migrations.push(sql); if (sql.startsWith('ALTER') && this.hasUserColumn) throw new Error('duplicate column name: user_id'); }
  hasUserColumn = false;
  async runAsync(sql: string, ...p: any[]) {
    if (sql.startsWith('INSERT OR IGNORE')) {
      if (!this.rows.some((r) => r.id === p[0])) this.rows.push({ id: p[0], op: p[1], payload_json: p[2], created_at: p[3], attempts: 0, next_attempt_at: 0, status: p[4], user_id: p[5] });
    } else if (sql.includes("SET status='done'")) this.rows.find((r) => r.id === p[0])!.status = 'done';
    else if (sql.includes("SET status='dead'")) { const r = this.rows.find((x) => x.id === p[1])!; r.status = 'dead'; r.attempts = p[0]; }
    else if (sql.startsWith('UPDATE outbox SET attempts')) { const r = this.rows.find((x) => x.id === p[2])!; r.attempts = p[0]; r.next_attempt_at = p[1]; }
    else if (sql.startsWith('UPDATE outbox SET user_id')) { for (const r of this.rows) if (r.user_id == null) { try { r.user_id = JSON.parse(r.payload_json).user_id ?? null; } catch { /* leave */ } } }
    else if (sql.includes("status='done'")) this.rows = this.rows.filter((r) => !(r.status === 'done' && r.created_at < p[0]));
    else if (sql.includes("status='dead'")) this.rows = this.rows.filter((r) => !(r.status === 'dead' && r.created_at < p[0]));
    else if (sql.includes('user_id IS NULL')) this.rows = this.rows.filter((r) => r.user_id != null && r.user_id === p[0]);
    else if (sql === 'DELETE FROM outbox') this.rows = [];
    return {};
  }
  async getAllAsync<T>(sql: string, ...p: any[]): Promise<T[]> {
    const mine = this.rows.filter((r) => r.status === 'pending' && r.user_id === p[0]);
    if (sql.includes('COUNT')) return [{ n: mine.length }] as any;
    return mine.sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1)) as any;
  }
}
