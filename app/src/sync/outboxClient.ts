// Wires the Outbox to expo-sqlite + Supabase and the flush triggers (NetInfo reconnect, app foreground).
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { Outbox, OutboxSendError, type OutboxDb, type OutboxSender } from './outbox';
import { throwForError } from './outboxErrors';
import { supabase } from '../lib/supabase';
import { requireSession } from '../lib/requireSession';

/**
 * Ops:
 *  - `insert`: payload {table, row-fields..., id}; idempotent upsert ignoring duplicates (on conflict (id) do nothing).
 *  - `rpc`:    payload {fn, args}; target RPCs must themselves be idempotent.
 */
export const supabaseSender: OutboxSender = async (op, payload, id) => {
  await requireSession(); // sent as anon the row is refused for good: keep it for a later flush
  if (op === 'insert') {
    const { table, entity: _e, ...row } = payload;
    const { error, status } = await supabase.from(table).upsert({ ...row, id }, { onConflict: 'id', ignoreDuplicates: true });
    throwForError(error, status);
  } else if (op === 'upsert') {
    // Keyed upsert for tables without a uuid PK (e.g. date_swipes). Later swiped_at wins; strict LWW
    // (`excluded.swiped_at > swiped_at`) must be enforced server-side. NOTE (pending, QA-B14): confirm the trigger or RPC.
    const { table, onConflict, entity: _e, id: _id, ...row } = payload;
    const { error, status } = await supabase.from(table).upsert(row, { onConflict });
    throwForError(error, status);
  } else if (op === 'rpc') {
    const { error, status } = await supabase.rpc(payload.fn, payload.args ?? {});
    throwForError(error, status);
  } else {
    throw new OutboxSendError(`unknown outbox op ${op}`, true);
  }
};

let outboxP: Promise<Outbox> | null = null;
let currentUser: string | null = null;

// Rows that failed for good ("dead"): the UI shows one gentle notice (see OutboxDeadNotice).
let unseenDead = 0;
const deadListeners = new Set<(n: number) => void>();
function noteDead(n: number) { unseenDead += n; deadListeners.forEach((l) => l(unseenDead)); }
export function subscribeDead(l: (n: number) => void): () => void {
  deadListeners.add(l);
  if (unseenDead > 0) l(unseenDead);
  return () => { deadListeners.delete(l); };
}
export function acknowledgeDead() { unseenDead = 0; deadListeners.forEach((l) => l(0)); }

/** Set from AppProvider when the session changes. Rows from any other user are dropped (B-01). */
export async function setOutboxUser(userId: string | null): Promise<void> {
  const changed = currentUser !== userId;
  currentUser = userId;
  if (!changed || !userId) return;
  const ob = await getOutbox();
  if (currentUser === userId) await ob.purgeForeign(userId);
}
/** Sign-out / delete-account: nothing queued may outlive the session. */
export async function wipeOutbox(): Promise<void> {
  currentUser = null;
  acknowledgeDead();
  try { await (await getOutbox()).wipe(); } catch { /* best effort */ }
}

export function getOutbox(): Promise<Outbox> {
  outboxP ??= (async () => {
    const SQLite = await import('expo-sqlite');
    const db = (await SQLite.openDatabaseAsync('outbox.db')) as unknown as OutboxDb;
    const ob = new Outbox(db, supabaseSender, Date.now, () => currentUser, { onDead: noteDead });
    await ob.init();
    return ob;
  })().catch((e) => { outboxP = null; throw e; });
  return outboxP;
}

export function flushOutbox(): void { getOutbox().then((o) => o.flush()).catch(() => {}); }

/** Start flush triggers; returns a cleanup function. */
export function startOutboxTriggers(): () => void {
  const flush = flushOutbox;
  const net = NetInfo.addEventListener((s) => { if (s.isConnected) flush(); });
  const app = AppState.addEventListener('change', (st) => { if (st === 'active') flush(); });
  flush();
  return () => { net(); app.remove(); };
}
