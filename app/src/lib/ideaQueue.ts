// Ideas are shown the moment they are submitted and saved one at a time, in order. A failed one keeps its id,
// so trying the same words again after a lost reply cannot add it twice. Lives outside the screen, so leaving
// the page neither stops a save nor forgets words that did not get through.
import type { VisitItem } from './visitApi';

export type QueuedIdea = { id: string; visitId: string; body: string; at: string };
export type IdeaQueueState = { pending: QueuedIdea[]; failed: QueuedIdea[] };
export type AddResult = { ok: true } | { ok: false; error: unknown };

export function createIdeaQueue(save: (id: string, visitId: string, body: string) => Promise<VisitItem>, newId: () => string) {
  let state: IdeaQueueState = { pending: [], failed: [] };
  let tail: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();
  const update = (next: Partial<IdeaQueueState>) => { state = { ...state, ...next }; listeners.forEach((l) => l()); };

  return {
    getState: () => state,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    /** `onSaved` puts the saved row in the list before the placeholder is dropped. */
    add(visitId: string, body: string, onSaved: (row: VisitItem) => unknown): Promise<AddResult> {
      const lost = state.failed.find((f) => f.visitId === visitId && f.body === body);
      const entry = { id: lost?.id ?? newId(), visitId, body, at: new Date().toISOString() };
      update({ pending: [...state.pending, entry], failed: state.failed.filter((f) => f !== lost) });
      const result = tail.then(async (): Promise<AddResult> => {
        try {
          const row = await save(entry.id, visitId, body);
          try { await onSaved(row); } catch { /* the next fetch shows it */ }
          update({ pending: state.pending.filter((p) => p !== entry) });
          return { ok: true };
        } catch (error) {
          update({ pending: state.pending.filter((p) => p !== entry), failed: [...state.failed, entry] });
          return { ok: false, error };
        }
      });
      tail = result;
      return result;
    },
    /** Forgets failures the server turns out to have (the reply was lost) and returns them. */
    settle(serverIds: string[]): QueuedIdea[] {
      const landed = state.failed.filter((f) => serverIds.includes(f.id));
      if (landed.length) update({ failed: state.failed.filter((f) => !landed.includes(f)) });
      return landed;
    },
  };
}

/** The server's items plus the ones still being saved, placed after everything already there. */
export function withPending(items: VisitItem[], pending: QueuedIdea[], visitId: string, myId: string): VisitItem[] {
  const last = Math.max(0, ...items.map((i) => i.position));
  return [...items, ...pending.filter((p) => p.visitId === visitId && !items.some((i) => i.id === p.id)).map((p, n): VisitItem => ({
    id: p.id, visit_id: visitId, couple_id: '', kind: 'idea', owner_id: null, created_by: myId, body: p.body,
    day: null, done: false, position: last + 1 + n, created_at: p.at,
  }))];
}
