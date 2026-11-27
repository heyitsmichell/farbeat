// Haptic vocabulary (doc 02 §2.1; design research §3). One named cue per meaning.
// Failures are swallowed: haptics are never critical and never the only signal.
import * as Haptics from 'expo-haptics';

const safe = (fn: () => Promise<void>) => { fn().catch(() => {}); };
const impact = (s: Haptics.ImpactFeedbackStyle) => safe(() => Haptics.impactAsync(s));
const notify = (t: Haptics.NotificationFeedbackType) => safe(() => Haptics.notificationAsync(t));

let burst = 0;
let burstAt = 0;

export const haptics = {
  /** Primary press-in / generic selection. */
  press: () => safe(() => Haptics.selectionAsync()),
  select: () => safe(() => Haptics.selectionAsync()),
  /** Light per send; Medium on every 5th tap within a burst (gaps < 1.5 s). */
  heartSend: () => {
    const t = Date.now();
    burst = t - burstAt < 1500 ? burst + 1 : 1;
    burstAt = t;
    impact(burst % 5 === 0 ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
  },
  /** Partner heart arrives in the foreground; soft, distinct from send. */
  heartReceive: () => impact(Haptics.ImpactFeedbackStyle.Soft),
  vibeSelect: () => safe(() => Haptics.selectionAsync()),
  vibeSent: () => impact(Haptics.ImpactFeedbackStyle.Light),
  promptReveal: () => notify(Haptics.NotificationFeedbackType.Success),
  swipeThreshold: () => safe(() => Haptics.selectionAsync()),
  /** Heavy impact, then success notification after 120 ms. */
  dateMatch: () => {
    impact(Haptics.ImpactFeedbackStyle.Heavy);
    setTimeout(() => notify(Haptics.NotificationFeedbackType.Success), 120);
  },
  /** One Medium at the hold-hands merge instant. */
  holdMerge: () => impact(Haptics.ImpactFeedbackStyle.Medium),
  letterBreak: () => impact(Haptics.ImpactFeedbackStyle.Light),
  letterOpen: () => notify(Haptics.NotificationFeedbackType.Success),
  /** Gentle failure / offline queue: Warning, never Error. */
  gentleFailure: () => notify(Haptics.NotificationFeedbackType.Warning),
};
