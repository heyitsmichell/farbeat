// First session read at app start. A read that throws means storage could not be read (iOS keeps the session "when
// unlocked" and may start the app on a locked phone), which is not the same as signed out: try again (QA-P2-269).
import { AppState } from 'react-native';

export const RETRY_MS = 2000;
export const MAX_ACTIVE_TRIES = 10; // failures with the app on screen before giving up, so the loading screen always ends

/** Calls done once: with what getSession resolved, or with null after giving up. Returns a function that stops it. */
export function loadFirstSession<S>(getSession: () => Promise<{ data: { session: S | null } }>, done: (session: S | null) => void): () => void {
  let stopped = false;
  let busy = false;
  let failed = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => { stopped = true; clearTimeout(timer); sub.remove(); };
  const finish = (session: S | null) => { stop(); done(session); };
  const attempt = async () => {
    if (stopped || busy) return;
    busy = true;
    clearTimeout(timer);
    try {
      const { data } = await getSession();
      if (!stopped) finish(data.session);
    } catch {
      if (stopped) return;
      if (AppState.currentState === 'active' && ++failed >= MAX_ACTIVE_TRIES) {
        try { require('@sentry/react-native').captureMessage('session storage unreadable', 'warning'); } catch { /* ignore */ }
        finish(null);
      } else if (AppState.currentState !== 'background') timer = setTimeout(attempt, RETRY_MS);
    } finally {
      busy = false;
    }
  };
  const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void attempt(); });
  void attempt();
  return stop;
}
