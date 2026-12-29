// Signing in with Google, and adding it in Settings > Ways to sign in. Apple comes with the paid Apple account:
//   expo-apple-authentication -> signInWithIdToken({ provider: 'apple', token, nonce }), see docs/research/auth-onboarding-research-2026-11-27.md
import { t } from '../i18n';
import { NOT_SET_UP_MSG, type ProviderOption } from './authProviders';
import { failKind, jwtClaims } from './confirmCode';
import { forgetGoogleAccount, pickGoogleAccount } from './googleSignIn';
import { supabase } from './supabase';

/** ok = signed in or connected. msg = what to show; null when the person just closed the sheet. */
export type ProviderResult = { ok: boolean; msg: string | null };

async function withGoogle(send: (c: { provider: 'google'; token: string; nonce: string }) => Promise<{ error: unknown }>, failed: (e: unknown) => string): Promise<ProviderResult> {
  const pick = await pickGoogleAccount();
  if ('problem' in pick) return { ok: false, msg: pick.problem === 'cancelled' ? null : t(`auth.google.${pick.problem}`) };
  try {
    const { error } = await send({ provider: 'google', ...pick });
    return error ? { ok: false, msg: failed(error) } : { ok: true, msg: null };
  } catch (e) { return { ok: false, msg: failed(e) }; }
}

/** On success the root gate sees the new session and moves on by itself. */
export async function startProviderSignIn(opt: ProviderOption): Promise<ProviderResult> {
  if (opt.mode === 'preview' || opt.provider !== 'google') return { ok: false, msg: NOT_SET_UP_MSG[opt.provider] };
  return withGoogle((c) => supabase.auth.signInWithIdToken(c), () => t('auth.google.failed'));
}

/** Adds a way to sign in to the account that is open now. */
export async function connectProvider(opt: ProviderOption): Promise<ProviderResult> {
  if (opt.mode === 'preview' || opt.provider !== 'google') return { ok: false, msg: NOT_SET_UP_MSG[opt.provider] };
  return withGoogle(async (c) => {
    // The server refuses a link without a one-time permit for exactly this Google account.
    const { sub } = jwtClaims(c.token) as { sub?: unknown };
    if (typeof sub !== 'string' || !sub) return { error: new Error('no sub') };
    const { error } = await supabase.rpc('allow_link', { p_provider: 'google', p_provider_id: sub });
    return error ? { error } : supabase.auth.linkIdentity(c);
  },
    (e) => t((e as { code?: string } | null)?.code === 'identity_already_exists' ? 'auth.google.taken' : 'auth.google.linkFailed'));
}

export type DisconnectResult = { result: 'ok' | 'offline' | 'failed' };
const notDone = (e: unknown): DisconnectResult => ({ result: failKind(e) === 'offline' ? 'offline' : 'failed' });

/** Signs out the other phones and takes Google off this account. This phone stays signed in. */
export async function disconnectGoogle(): Promise<DisconnectResult> {
  try {
    const { data, error } = await supabase.auth.getUserIdentities();
    if (error) return notDone(error);
    const all = data?.identities ?? [];
    const google = all.find((i) => i.provider === 'google');
    if (google && all.length < 2) return { result: 'failed' };
    // Others go first, so a failure keeps the Google row and allows another try.
    const out = await supabase.auth.signOut({ scope: 'others' });
    if (out.error) return notDone(out.error);
    // Not there: an earlier try got through.
    if (google) {
      const r = await supabase.auth.unlinkIdentity(google);
      if (r.error) return notDone(r.error);
      // Again: that Google account could have signed in between the two calls.
      try { await supabase.auth.signOut({ scope: 'others' }); } catch { /* best effort */ }
    }
  } catch (e) { return notDone(e); }
  // Unlinking leaves the stored session saying "google", which keeps Change email closed until the token renews.
  try { await supabase.auth.refreshSession(); } catch { /* best effort */ }
  await forgetGoogleAccount();
  return { result: 'ok' };
}
