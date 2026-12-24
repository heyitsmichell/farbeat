// Signing in with Google, and adding it in Settings > Ways to sign in. Apple comes with the paid Apple account:
//   expo-apple-authentication -> signInWithIdToken({ provider: 'apple', token, nonce }), see docs/research/auth-onboarding-research-2026-11-27.md
import { t } from '../i18n';
import { NOT_SET_UP_MSG, type ProviderOption } from './authProviders';
import { pickGoogleAccount } from './googleSignIn';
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
  return withGoogle((c) => supabase.auth.linkIdentity(c),
    (e) => t((e as { code?: string } | null)?.code === 'identity_already_exists' ? 'auth.google.taken' : 'auth.google.linkFailed'));
}
