// Packing lists: one private ("pack") and one shared ("shared_pack"), each with its own add queue.
import { errorCode, friendlyError } from './errors';
import { createIdeaQueue, type QueuedIdea } from './ideaQueue';
import { supabase } from './supabase';
import { addVisitItem, type VisitItem } from './visitApi';
import { uuidv7 } from '../sync/uuidv7';

export type PackKind = 'pack' | 'shared_pack';

const queues = new Map<string, ReturnType<typeof createIdeaQueue>>();

/** Lives outside the screen, like the ideas queue. Per person too, so private words never cross accounts. */
export function packQueue(kind: PackKind, userId: string) {
  const key = `${userId}:${kind}`;
  let queue = queues.get(key);
  if (!queue) {
    queue = createIdeaQueue(async (id, visitId, body) => {
      // The server saves under whoever is signed in, which must still be the person who typed this.
      const { data } = await supabase.auth.getSession();
      if (data.session?.user.id !== userId) throw new Error('UNAUTHENTICATED');
      return addVisitItem(id, visitId, body, kind);
    }, uuidv7);
    queues.set(key, queue);
  }
  return queue;
}

const inList = (i: VisitItem, kind: PackKind, myId: string) => i.kind === kind && (kind !== 'pack' || i.owner_id === myId);

/** One list: open first, then done; each by position, then by when it was added. */
export function sortPack(items: VisitItem[], kind: PackKind, myId: string): VisitItem[] {
  return items.filter((i) => inList(i, kind, myId))
    .sort((a, b) => Number(a.done) - Number(b.done) || a.position - b.position || Date.parse(a.created_at) - Date.parse(b.created_at));
}

/** The server's items plus this list's rows that are still being saved, placed after everything in that list. */
export function withPendingPack(items: VisitItem[], pending: QueuedIdea[], kind: PackKind, visitId: string, myId: string): VisitItem[] {
  const last = Math.max(0, ...items.filter((i) => inList(i, kind, myId)).map((i) => i.position));
  const waiting = pending.filter((p) => p.visitId === visitId && !items.some((i) => i.id === p.id));
  return [...items, ...waiting.map((p, n): VisitItem => ({
    id: p.id, visit_id: visitId, couple_id: '', kind, owner_id: kind === 'pack' ? myId : null, created_by: myId,
    body: p.body, day: null, done: false, position: last + 1 + n, created_at: p.at,
  }))];
}

export function packError(err: unknown): string {
  return errorCode(err) === 'LIMIT_REACHED' ? 'That list is full at 100. Remove one to add another.' : friendlyError(err);
}
