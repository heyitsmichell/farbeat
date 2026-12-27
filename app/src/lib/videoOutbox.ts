// Little videos waiting on this phone. A video is only forgotten here once the server has it, so nothing filmed is lost
// to a bad connection or a closed app. Pure: files, network and storage come in as `deps` (see videoSend.ts).
export type DraftState = 'kept' | 'waiting' | 'sending' | 'failed';
export type VideoDraft = {
  id: string; // also the server id and the file name, so sending twice can't make two videos
  coupleId: string;
  file: string; // name only: iOS moves the app's folder on every update
  ms: number;
  note: string;
  canSave: boolean;
  replyTo: string | null;
  at: string;
  state: DraftState;
  uploaded?: boolean;
  wifiOnly?: boolean;
};
export type OutboxView = { drafts: VideoDraft[]; progress: Record<string, number> };
export type OutboxDeps = {
  load: () => string | undefined;
  save: (json: string) => void;
  upload: (d: VideoDraft, onProgress: (f: number) => void, signal: AbortSignal) => Promise<void>;
  send: (d: VideoDraft) => Promise<void>;
  removeFile: (d: VideoDraft) => void;
  online: () => boolean;
  onWifi: () => boolean;
  /** 'later' = no connection; 'limit' = today's free video is used; 'paused' = the server takes no videos just now; anything else is a real failure. */
  classify: (e: unknown) => 'later' | 'limit' | 'paused' | 'failed';
  onSent?: (d: VideoDraft) => void;
  /** The server no longer has the uploaded file. */
  fileGone?: (e: unknown) => boolean;
};
export type SendResult = 'sent' | 'waiting' | 'limit' | 'paused' | 'failed' | 'gone';

export function parseDrafts(json: string | undefined): VideoDraft[] {
  try {
    const v: unknown = JSON.parse(json ?? '[]');
    if (!Array.isArray(v)) return [];
    return (v as VideoDraft[])
      .filter((d) => d && typeof d.id === 'string' && typeof d.file === 'string' && typeof d.coupleId === 'string' && typeof d.ms === 'number')
      .map((d) => (d.state === 'sending' ? { ...d, state: 'waiting' } : d)); // the app closed halfway
  } catch { return []; }
}

export function createVideoOutbox(deps: OutboxDeps) {
  let view: OutboxView = { drafts: parseDrafts(deps.load()), progress: {} };
  let round: Promise<void> | null = null;
  let again = false; // asked to run while running: one more round, or a reconnect right after a failure is missed
  let current: { id: string; abort: AbortController } | null = null;
  const listeners = new Set<() => void>();
  const waiters = new Map<string, ((r: SendResult) => void)[]>();
  const emit = () => listeners.forEach((l) => l());
  const setDrafts = (drafts: VideoDraft[]) => { view = { ...view, drafts }; deps.save(JSON.stringify(drafts)); emit(); };
  const patch = (id: string, p: Partial<VideoDraft>) => setDrafts(view.drafts.map((d) => (d.id === id ? { ...d, ...p } : d)));
  const find = (id: string) => view.drafts.find((d) => d.id === id);
  const setProgress = (id: string, f: number | null) => {
    const progress = { ...view.progress };
    if (f == null) delete progress[id]; else progress[id] = f;
    view = { ...view, progress }; emit();
  };
  const tell = (id: string, r: SendResult) => { const w = waiters.get(id) ?? []; waiters.delete(id); w.forEach((f) => f(r)); };
  const canGo = (d: VideoDraft) => d.state === 'waiting' && deps.online() && (!d.wifiOnly || deps.onWifi());

  async function one(d: VideoDraft): Promise<void> {
    const abort = new AbortController();
    current = { id: d.id, abort };
    patch(d.id, { state: 'sending' });
    const upload = async () => {
      setProgress(d.id, 0);
      await deps.upload(d, (f) => { if (!abort.signal.aborted) setProgress(d.id, Math.min(1, Math.max(0, f))); }, abort.signal);
      if (find(d.id)) patch(d.id, { uploaded: true });
    };
    try {
      if (!d.uploaded) await upload();
      if (!find(d.id)) return; // deleted while it was on its way
      try {
        await deps.send(find(d.id)!);
      } catch (e) {
        // Uploaded in an earlier run and since cleaned up: once more, right away.
        if (!d.uploaded || !find(d.id) || !deps.fileGone?.(e)) throw e;
        patch(d.id, { uploaded: false });
        await upload();
        if (!find(d.id)) return;
        await deps.send(find(d.id)!);
      }
      deps.removeFile(d);
      setDrafts(view.drafts.filter((x) => x.id !== d.id));
      deps.onSent?.(d);
      tell(d.id, 'sent');
    } catch (e) {
      if (!find(d.id)) return;
      const why = deps.classify(e);
      // The server deletes unsent files after a day, so a clip that stays here is uploaded again next time.
      patch(d.id, why === 'later' ? { state: 'waiting' } : { state: why === 'failed' ? 'failed' : 'kept', uploaded: false });
      tell(d.id, why === 'later' ? 'waiting' : why);
      if (why === 'later') throw e; // stop the round: the next one would fail the same way
    } finally { current = null; setProgress(d.id, null); }
  }

  async function rounds(): Promise<void> {
    await Promise.resolve(); // so `round` is set before anything can finish
    do {
      again = false;
      try {
        for (let next = view.drafts.find(canGo); next; next = view.drafts.find(canGo)) await one(next);
      } catch { /* offline: run() is called again when the connection is back */ }
    } while (again);
    round = null;
    for (const d of view.drafts) if (d.state === 'waiting') tell(d.id, 'waiting');
  }
  /** Sends everything that can go, one at a time. Safe to call as often as you like. */
  function run(): Promise<void> {
    if (round) again = true; else round = rounds();
    return round;
  }

  return {
    getView: () => view,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    add(d: Omit<VideoDraft, 'state'>, state: 'kept' | 'waiting') { setDrafts([{ ...d, state }, ...view.drafts.filter((x) => x.id !== d.id)]); },
    /** Queue it and say how it went: 'waiting' means it goes by itself later. */
    send(id: string): Promise<SendResult> {
      if (!find(id)) return Promise.resolve('gone');
      const done = new Promise<SendResult>((r) => { waiters.set(id, [...(waiters.get(id) ?? []), r]); });
      if (find(id)!.state !== 'sending') patch(id, { state: 'waiting' });
      if (!round && !canGo(find(id)!)) tell(id, 'waiting');
      void run();
      return done;
    },
    update(id: string, p: Pick<VideoDraft, 'note' | 'canSave'>) { patch(id, p); },
    setWifiOnly(id: string, on: boolean) { patch(id, { wifiOnly: on }); if (!on) void run(); },
    remove(id: string) {
      const d = find(id);
      if (!d) return;
      setDrafts(view.drafts.filter((x) => x.id !== id));
      if (current?.id === id) current.abort.abort();
      deps.removeFile(d);
      tell(id, 'gone');
    },
    /** The account is going: stop the upload and drop every clip. */
    clear() {
      const { drafts } = view;
      current?.abort.abort();
      setDrafts([]);
      for (const d of drafts) {
        try { deps.removeFile(d); } catch { /* the others still go */ }
        tell(d.id, 'gone');
      }
    },
    run,
  };
}
export type VideoOutbox = ReturnType<typeof createVideoOutbox>;
