// What waits for the app lock (R2-C-01): a link or notification tap that arrives while the app is locked, or just
// before it notices that it must lock. One slot, so only the last one opens. Pure, so Jest can test it.

type Held = { open: () => void; drop?: () => void };
let held: Held | null = null;

/** `drop` runs when a newer one takes its place. */
export function holdUntilUnlock(open: () => void, drop?: () => void) {
  const old = held;
  held = { open, drop };
  old?.drop?.();
}

export function releaseHeld() {
  const h = held;
  held = null;
  h?.open();
}

// Held links are opened by the root layout, which owns the router.
let opener: ((href: string) => void) | null = null;
let waiting: string | null = null;

export function setLinkOpener(open: (href: string) => void) {
  opener = open;
  if (waiting) { const href = waiting; waiting = null; open(href); }
  return () => { if (opener === open) opener = null; };
}

/** `farbeat://memories/1?a=b` -> `/memories/1?a=b` (the app has no web links of its own). */
export function hrefFromUrl(url: string): string {
  return '/' + url.replace(/^[a-z][a-z0-9+.-]*:(\/\/)?/i, '').replace(/^\/+/, '');
}

/** True: the link is kept for after unlock, and must not be opened now. */
export function holdLink(url: string, locked: boolean): boolean {
  if (!locked || url.includes('expo-development-client')) return false; // the dev launcher's own link is no page
  const href = hrefFromUrl(url);
  holdUntilUnlock(() => { if (opener) opener(href); else waiting = href; });
  return true;
}

/** Test helper. */
export function __resetQueue() { held = null; opener = null; waiting = null; }
