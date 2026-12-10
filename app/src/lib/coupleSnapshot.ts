// Last Android Couple widget snapshot, so a background heart push can re-render it with a new count (DUO-08).
// MMKV is required lazily so importing this module never loads native code (unit tests, headless contexts that lack it).
import type { CoupleWidgetProps } from '../widgets/CoupleWidget';

const KEY = 'couple-widget-snapshot';
const store = (): { getString: (k: string) => string | undefined; set: (k: string, v: string) => void; remove?: (k: string) => boolean; delete?: (k: string) => void } | null => {
  try { return require('./mmkv').storage; } catch { return null; }
};

export function saveCoupleSnapshot(p: CoupleWidgetProps): void {
  try { store()?.set(KEY, JSON.stringify(p)); } catch { /* best effort */ }
}

export function lastCoupleSnapshot(): CoupleWidgetProps | null {
  try { const s = store()?.getString(KEY); return s ? (JSON.parse(s) as CoupleWidgetProps) : null; } catch { return null; }
}

/** R18-05: drop the saved snapshot (sign out, unpair) so a late background push cannot redraw the old partner. */
export function clearCoupleSnapshot(): void {
  try { const s = store(); if (s?.remove) s.remove(KEY); else s?.delete?.(KEY); } catch { /* best effort */ }
}
