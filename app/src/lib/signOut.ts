// Shared sign-out (B-02): revoke the widget token while the session is still valid, then stop pushes, then sign out.
// Every step before signOut is best effort and time-boxed so a bad connection never traps someone signed in.
// The final signOut uses local scope (QA-O60) so signing out of this phone never depends on the network. If the
// server revoke fails after the local session is already gone, that still counts as success.
import { supabase } from './supabase';
import { revokeWidgetTokens } from './delightApi';
import { unregisterPush } from './pushRegistration';
import { disposeListenChannel } from './listenApi';
import { storedDeviceId } from '../widgets/credentials';

const STEP_LIMIT_MS = 5000;

export function limited<T>(p: Promise<T>, ms = STEP_LIMIT_MS): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<undefined>((r) => { timer = setTimeout(() => r(undefined), ms); });
  return Promise.race([p.catch(() => undefined), t]).finally(() => { if (timer) clearTimeout(timer); });
}

/** Only this phone's token: the user's other phones stay signed in, so their widgets keep theirs. */
async function revokeThisPhonesWidgetToken(): Promise<void> {
  let id: string | null;
  try { id = await storedDeviceId(); }
  catch { return revokeWidgetTokens(); } // unreadable: better all phones than leaving this one's token valid
  if (!id) return; // never minted here: nothing to revoke
  try { await revokeWidgetTokens(id); }
  catch (e) {
    if ((e as { code?: string }).code !== 'PGRST202') throw e;
    await revokeWidgetTokens(); // server without migration 0059 does not know the argument
  }
}

export async function signOutEverywhere() {
  await limited(revokeThisPhonesWidgetToken()); // needs the live session, so it must come first
  await limited(unregisterPush());
  await limited(disposeListenChannel()); // ADR-023: leave no joined listen room behind
  const result = await supabase.auth.signOut({ scope: 'local' });
  if (!result?.error) return result;
  // The local session is removed before the server revoke, so a missing session means this phone is signed out.
  const { data } = await supabase.auth.getSession();
  return data?.session ? result : { error: null };
}
