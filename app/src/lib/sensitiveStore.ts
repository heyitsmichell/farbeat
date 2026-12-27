// Which received pictures and videos are covered. Memory only: never log, store or send anything from here.
import type { Policy } from '../../modules/sensitive-check';

export type Kind = 'image' | 'video';
export type State = 'clear' | 'checking' | 'covered';
type Entry = { state: State; failed?: boolean; timer?: ReturnType<typeof setTimeout> };

/** Own uploads live under <couple>/<my id>/. Anything else counts as received. */
export const isOwnPath = (path: string, myId: string | null | undefined): boolean => !!myId && path.split('/')[1] === myId;

export function createSensitive(o: { policy: () => Policy; check: (uri: string, kind: Kind) => Promise<boolean>; timeoutMs?: number }) {
  let policy: Policy | null = null;
  let version = 0;
  const entries = new Map<string, Entry>();
  const shown = new Set<string>();
  const listeners = new Set<() => void>();
  const changed = () => { version++; listeners.forEach((f) => f()); };
  const read = () => (policy ??= o.policy());

  const settle = (id: string, e: Entry, state: State, failed?: boolean) => {
    if (entries.get(id) !== e) return; // thrown away since
    clearTimeout(e.timer);
    e.state = state; e.failed = failed;
    changed();
  };
  const state = (id: string): State => {
    const p = read();
    if (p === 'off' || (p !== 'descriptive' && shown.has(id))) return 'clear';
    return entries.get(id)?.state ?? 'checking';
  };

  return {
    policy: read,
    state,
    version: () => version,
    subscribe(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; },
    /** One check per item, however many places show it. */
    start(id: string, uri: string, kind: Kind) {
      if (state(id) !== 'checking' || entries.has(id)) return;
      const e: Entry = { state: 'checking' };
      entries.set(id, e);
      // A late answer still counts: a long video that turns out fine is uncovered then.
      e.timer = setTimeout(() => settle(id, e, 'covered', true), o.timeoutMs ?? 5000);
      o.check(uri, kind).then((bad) => settle(id, e, bad ? 'covered' : 'clear'), () => settle(id, e, 'covered', true));
    },
    /** The file could not be fetched, so it cannot be checked. */
    fail(id: string) {
      if (entries.has(id)) return;
      entries.set(id, { state: 'covered', failed: true });
      changed();
    },
    show(id: string) {
      if (read() === 'descriptive') return;
      shown.add(id);
      changed();
    },
    reset() {
      for (const e of entries.values()) clearTimeout(e.timer);
      entries.clear(); shown.clear(); policy = null;
      changed();
    },
    /** The app came back: the setting may have changed, and what failed gets another try. */
    refresh() {
      const now = o.policy();
      const before = policy;
      policy = now;
      let dirty = now !== before;
      for (const [id, e] of entries) if (now !== before || e.failed) { clearTimeout(e.timer); entries.delete(id); dirty = true; }
      if (dirty) changed();
    },
    /** For work outside a page (saving): waits for the answer. */
    passes(id: string, uri: string, kind: Kind): Promise<boolean> {
      this.start(id, uri, kind);
      return new Promise((resolve) => {
        let off: (() => void) | null = null;
        const look = () => { const s = state(id); if (s === 'checking' && entries.has(id)) return false; off?.(); resolve(s === 'clear'); return true; };
        if (!look()) off = this.subscribe(look);
      });
    },
  };
}
