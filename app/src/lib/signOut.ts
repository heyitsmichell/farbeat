// Shared sign-out (B-02): revoke the widget token while the session is still valid, then stop pushes, then sign out.
// Every step before signOut is best effort and time-boxed so a bad connection never traps someone signed in.
import { supabase } from './supabase';
import { revokeWidgetTokens } from './delightApi';
import { unregisterPush } from './pushRegistration';

const STEP_LIMIT_MS = 5000;

export function limited<T>(p: Promise<T>, ms = STEP_LIMIT_MS): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<undefined>((r) => { timer = setTimeout(() => r(undefined), ms); });
  return Promise.race([p.catch(() => undefined), t]).finally(() => { if (timer) clearTimeout(timer); });
}

export async function signOutEverywhere() {
  await limited(revokeWidgetTokens()); // needs the live session, so it must come first
  await limited(unregisterPush());
  return supabase.auth.signOut();
}
