// Wires the Outbox to expo-sqlite + Supabase and the flush triggers (NetInfo reconnect, app foreground).
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { Outbox, type OutboxDb, type OutboxSender } from './outbox';
import { supabase } from '../lib/supabase';

/**
 * Ops:
 *  - `insert`: payload {table, row-fields..., id}; idempotent upsert ignoring duplicates (on conflict (id) do nothing).
 *  - `rpc`:    payload {fn, args}; target RPCs must themselves be idempotent.
 */
export const supabaseSender: OutboxSender = async (op, payload, id) => {
  if (op === 'insert') {
    const { table, entity: _e, ...row } = payload;
    const { error } = await supabase.from(table).upsert({ ...row, id }, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  } else if (op === 'upsert') {
    // Keyed upsert for tables without a uuid PK (e.g. date_swipes). Later swiped_at wins; strict LWW
    // (`excluded.swiped_at > swiped_at`) must be enforced server-side. TODO(backend): confirm trigger/RPC.
    const { table, onConflict, entity: _e, id: _id, ...row } = payload;
    const { error } = await supabase.from(table).upsert(row, { onConflict });
    if (error) throw new Error(error.message);
  } else if (op === 'rpc') {
    const { error } = await supabase.rpc(payload.fn, payload.args ?? {});
    if (error) throw new Error(error.message);
  } else {
    throw new Error(`unknown outbox op ${op}`);
  }
};

let outbox: Outbox | null = null;

export async function getOutbox(): Promise<Outbox> {
  if (outbox) return outbox;
  const SQLite = await import('expo-sqlite');
  const db = (await SQLite.openDatabaseAsync('outbox.db')) as unknown as OutboxDb;
  const ob = new Outbox(db, supabaseSender);
  await ob.init();
  outbox = ob;
  return ob;
}

/** Start flush triggers; returns a cleanup function. */
export function startOutboxTriggers(): () => void {
  const flush = () => { getOutbox().then((o) => o.flush()).catch(() => {}); };
  const net = NetInfo.addEventListener((s) => { if (s.isConnected) flush(); });
  const app = AppState.addEventListener('change', (st) => { if (st === 'active') flush(); });
  flush();
  return () => { net(); app.remove(); };
}
