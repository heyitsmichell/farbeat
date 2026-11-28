// Social sign-in handlers. STUBS: accounts (Apple Services/Google OAuth clients) are not set up yet.
// NOTE (pending, QA-B14): implement per docs/research/auth-onboarding-research-2026-11-27.md "Decisions":
//   Apple  -> expo-apple-authentication -> supabase.auth.signInWithIdToken({ provider: 'apple', token, nonce })
//   Google -> react-native-nitro-google-signin -> supabase.auth.signInWithIdToken({ provider: 'google', token })
// and linkIdentityWithIdToken for Settings > Ways to sign in.
import { NOT_SET_UP_MSG, type ProviderOption } from './authProviders';

/** Returns a friendly message to show, or null when sign-in was started. */
export async function startProviderSignIn(opt: ProviderOption): Promise<string | null> {
  if (opt.mode === 'preview') return NOT_SET_UP_MSG[opt.provider];
  // NOTE (pending, QA-B14): real handler needs the native sign-in modules. Until then, 'on' without a native module behaves like preview.
  return NOT_SET_UP_MSG[opt.provider];
}
