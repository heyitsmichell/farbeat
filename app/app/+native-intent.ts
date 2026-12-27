// Expo Router gives Android 150 ms to hand over the link that opened the app, then opens Today and drops the link.
// The first start after an install is slower than that (QA-P2-180), so ask again and wait properly.
import { Linking, Platform } from 'react-native';
import { createURL } from 'expo-linking';
import { isLockedNow } from '../src/lib/appLock';
import { holdLink } from '../src/lib/lockGateQueue';

/** Only so a phone that never answers cannot hold the app on a blank screen. */
const WAIT_MS = 3000;

export async function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): Promise<string> {
  const url = await realPath(path, initial);
  // Locked (R2-C-01): nothing opens now. A start gets the root page, a running app stays where it is.
  if (url === createURL('/') || !holdLink(url, isLockedNow())) return url;
  return initial ? createURL('/') : '';
}

async function realPath(path: string, initial: boolean): Promise<string> {
  // The root address is what the router passes on when it got no link.
  if (!initial || Platform.OS !== 'android' || path !== createURL('/')) return path;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), WAIT_MS); });
  try { return (await Promise.race([Linking.getInitialURL(), late])) ?? path; }
  catch { return path; }
  finally { clearTimeout(timer); }
}
