// First session read at app start. A read that throws means storage could not be read (iOS keeps the session "when
// unlocked" and may start the app on a locked phone), which is not the same as signed out: try again (QA-P2-269).
// After giving up it goes on looking, slowly and on each return to the front, until stopped by an auth event.
// A refresh that fails for lack of network is not signed out either: the session in storage is used.
import { AppState } from 'react-native';

export const RETRY_MS = 2000;
export const MAX_ACTIVE_TRIES = 10; // failures with the app on screen before giving up, so the loading screen always ends
export const LATE_RETRY_MS = 30_000; // after giving up
export const SLOW_MS = 4000; // offline, getSession retries the refresh for about 30 s: do not wait for it

type Answer<S> = { data: { session: S | null }; error?: unknown };

/**
 * Calls done once: with what getSession resolved, with the stored session when it is slow or the network failed, or with
 * null after giving up, and in that case once more if a session can be read later. Returns a function that stops it.
 */
export function loadFirstSession<S>(getSession: () => Promise<Answer<S>>, readStored: () => Promise<S | null>, done: (session: S | null) => void): () => void {
  let stopped = false;
  let busy = false;
  let failed = 0;
  let gaveUp = false; // done(null) has been called
  let timer: ReturnType<typeof setTimeout> | undefined;
  let slow: ReturnType<typeof setTimeout> | undefined;
  const stop = () => { stopped = true; clearTimeout(timer); clearTimeout(slow); sub.remove(); };
  const finish = (session: S | null) => { stop(); if (session || !gaveUp) done(session); };
  const attempt = async () => {
    if (stopped || busy) return;
    busy = true;
    clearTimeout(timer);
    try {
      const real = getSession();
      let answer = await Promise.race([real, new Promise<null>((r) => { slow = setTimeout(() => r(null), SLOW_MS); })]);
      clearTimeout(slow);
      if (stopped) return;
      if (!answer) {
        const stored = await readStored();
        if (stopped) return;
        if (stored) return finish(stored); // the real answer still arrives, as an auth event
        answer = await real;
      }
      let { session } = answer.data;
      // By name: the class is what auth-js gives a network failure or a 502-504.
      if (!session && (answer.error as { name?: string } | null | undefined)?.name === 'AuthRetryableFetchError') session = await readStored();
      if (!stopped) finish(session);
    } catch {
      if (stopped) return;
      if (!gaveUp && AppState.currentState === 'active' && ++failed >= MAX_ACTIVE_TRIES) {
        gaveUp = true;
        try { require('@sentry/react-native').captureMessage('session storage unreadable', 'warning'); } catch { /* ignore */ }
        done(null);
      }
      if (!stopped && AppState.currentState !== 'background') timer = setTimeout(attempt, gaveUp ? LATE_RETRY_MS : RETRY_MS);
    } finally {
      busy = false;
    }
  };
  const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void attempt(); });
  void attempt();
  return stop;
}
