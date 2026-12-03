// Gentle store-review ask: only after a happy moment, rarely, and never with a custom pre-prompt.
import * as StoreReview from 'expo-store-review';
import { prefs } from './mmkv';
import { isLocked } from './appLock';

const DAY = 86_400_000;
export const REVIEW_MIN_INSTALL_DAYS = 7;
export const REVIEW_GAP_DAYS = 120;
export const REVIEW_MAX_ASKS = 3;
const FIRST_KEY = 'review-first-launch';
const LAST_KEY = 'review-last-ask';
const COUNT_KEY = 'review-ask-count';

export function reviewAllowed(s: { now: number; firstLaunch: number | null; lastAsk: number | null; count: number }): boolean {
  if (s.firstLaunch == null || s.now - s.firstLaunch < REVIEW_MIN_INSTALL_DAYS * DAY) return false;
  if (s.count >= REVIEW_MAX_ASKS) return false;
  if (s.lastAsk != null && s.now - s.lastAsk < REVIEW_GAP_DAYS * DAY) return false;
  return true;
}

const num = (k: string): number | null => {
  try { const v = prefs.getString(k); const n = v == null ? NaN : Number(v); return Number.isFinite(n) ? n : null; } catch { return null; }
};

/** Call once at app start (idempotent). */
export function noteFirstLaunch(now = Date.now()) {
  try { if (num(FIRST_KEY) == null) prefs.set(FIRST_KEY, String(now)); } catch { /* storage unavailable */ }
}

export async function maybeAskForReview(_trigger: 'letter-opened' | 'memory-saved', now = Date.now()): Promise<boolean> {
  try {
    noteFirstLaunch(now);
    if (isLocked()) return false;
    if (!reviewAllowed({ now, firstLaunch: num(FIRST_KEY), lastAsk: num(LAST_KEY), count: num(COUNT_KEY) ?? 0 })) return false;
    if (!(await StoreReview.isAvailableAsync())) return false;
    prefs.set(LAST_KEY, String(now));
    prefs.set(COUNT_KEY, String((num(COUNT_KEY) ?? 0) + 1));
    await StoreReview.requestReview();
    return true;
  } catch { return false; }
}
