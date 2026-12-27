// The Live Activity token belongs to one phone, so the server is told which push token it goes with (R2-A-07).
import { registerPushIfGranted } from './pushRegistration';
import { supabase } from './supabase';

export async function saveLiveActivityToken(token: string): Promise<void> {
  const push = await registerPushIfGranted(); // the server finds this phone's row by it, so it must be there
  if (push.ok) {
    const { error } = await supabase.rpc('set_live_activity_token', { p_token: token, p_push_token: push.token });
    if ((error as { code?: string } | null)?.code !== 'PGRST202') return; // else: a server without migration 0068
  }
  await supabase.rpc('set_live_activity_token', { p_token: token });
}
