import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform, useWindowDimensions } from 'react-native';
import type { VideoPlayer } from 'expo-video';

/** How long things have to stay still first. */
export const REPAINT_AFTER_MS = 400;
/** A clip this close to its end counts as ended, here and on the Play buttons. */
export const ENDED_WITHIN_S = 0.5;
// Where an ended clip is redrawn, in seconds before the end. Any closer leaves only a frame or two to decode,
// and Android often draws none of them.
const ENDED_NEAR_S = 0.4;
const ENDED_FAR_S = 0.43;
const NUDGE = 0.03;
const near = (a: number, b: number) => Math.abs(a - b) < NUDGE / 2;

/**
 * Android can leave a paused video black after the screen goes off and on (a fold does that too), after Home and
 * back, or after a resize (QA-P2-242). Seek so the frame is drawn again;
 * Android skips a seek to where it already is, so each one goes a hair to one side, then back.
 * `layout` is the page's layout kind.
 */
export function useRepaintFrame(player: VideoPlayer, layout: string) {
  const { width, height } = useWindowDimensions();
  const key = `${layout}:${width}x${height}`;
  const last = useRef(key);
  const nudged = useRef({ from: 0, to: -1 }); // where the pause really was, and where we last put it
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // One shared timer: each new reason to repaint starts the wait again.
  const repaintSoon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // Nothing to draw on while in the background; coming back asks again.
      if (AppState.currentState !== 'active') return;
      try {
        const { currentTime, duration, playing } = player;
        if (playing || !(duration > 0)) return;
        const limit = duration - ENDED_WITHIN_S;
        if (currentTime < limit) {
          const from = near(currentTime, nudged.current.to) ? nudged.current.from : currentTime;
          // Forwards, unless that would make it count as ended (and there is room to go back).
          const aside = from + NUDGE < limit || from < NUDGE ? from + NUDGE : from - NUDGE;
          const to = near(currentTime, from) ? aside : from;
          nudged.current = { from, to };
          player.currentTime = to;
          return;
        }
        player.pause(); // at the end it still wants to play, and a seek back would start it again
        // Both are within ENDED_WITHIN_S of the end. The floors keep a very short clip at 0 or more, still in turns.
        const nearer = Math.max(NUDGE, duration - ENDED_NEAR_S);
        player.currentTime = near(currentTime, nearer) ? Math.max(0, duration - ENDED_FAR_S) : nearer;
      } catch { /* released with the page */ }
    }, REPAINT_AFTER_MS);
  }, [player]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') repaintSoon(); });
    return () => { sub.remove(); clearTimeout(timer.current); };
  }, [repaintSoon]);

  useEffect(() => {
    if (Platform.OS !== 'android' || last.current === key) return;
    last.current = key;
    repaintSoon();
  }, [key, repaintSoon]);
}
