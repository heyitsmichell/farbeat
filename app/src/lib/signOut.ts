// Shared sign-out (B-02): revoke the widget token while the session is still valid, then stop pushes, then sign out.
// Every step before signOut is best effort and time-boxed so a bad connection never traps someone signed in.
// The final signOut uses local scope (QA-O60) so signing out of this phone never depends on the network. If the
// server revoke fails after the local session is already gone, that still counts as success.
import { supabase } from './supabase';
import { revokeWidgetTokens } from './delightApi';
import { unregisterPush } from './pushRegistration';
import { disposeListenChannel } from './listenApi';

const STEP_LIMIT_MS = 5000;

export function limited<T>(p: Promise<T>, ms = STEP_LIMIT_MS): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<undefined>((r) => { timer = setTimeout(() => r(undefined), ms); });
  return Promise.race([p.catch(() => undefined), t]).finally(() => { if (timer) clearTimeout(timer); });
}

export async function signOutEverywhere() {
  await limited(revokeWidgetTokens()); // needs the live session, so it must come first
  await limited(unregisterPush());
  await limited(disposeListenChannel()); // ADR-023: leave no joined listen room behind
  const result = await supabase.auth.signOut({ scope: 'local' });
  if (!result?.error) return result;
  // The local session is removed before the server revoke, so a missing session means this phone is signed out.
  const { data } = await supabase.auth.getSession();
  return data?.session ? result : { error: null };
}
