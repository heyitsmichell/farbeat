// What a tap in the Wearing picker does (CONTRACT-mochi-accessories-2027-01-01, section 2). Pure, so Jest can test it.
import { MOCHI_WEAR_PRO, type MochiWearKey } from '../theme/tokens';

export type WearTap =
  /** Already on: drop anything being tried on, save nothing. */
  | 'back'
  /** A Pro item without Pro: show it in my preview only. Nothing is saved or sent. */
  | 'try'
  | 'save';

/** `pro` is false while it isn't known yet: a Pro item is then tried on first, and "Keep" lets the server decide. */
export function wearTap(item: MochiWearKey | null, wearing: MochiWearKey | null, pro: boolean): WearTap {
  if (item === wearing) return 'back';
  return item && MOCHI_WEAR_PRO[item] && !pro ? 'try' : 'save';
}

/** What "Keep" does. Solo there is no button: Pro belongs to a couple. */
export function keepTap(pro: boolean, known: boolean): 'save' | 'sheet' {
  return pro || !known ? 'save' : 'sheet';
}

/** The preview stays on top while scrolling, unless it would cover most of the page. */
export function previewSticks(twoPanes: boolean, fontScale: number, windowHeight: number): boolean {
  return !twoPanes && fontScale < 1.35 && windowHeight >= 640;
}

/** Two panes share one scroll, so on a low window (a phone on its side) the preview can scroll away there too. */
export function previewCanHide(twoPanes: boolean, fontScale: number, windowHeight: number): boolean {
  return twoPanes ? windowHeight < 640 : !previewSticks(twoPanes, fontScale, windowHeight);
}
