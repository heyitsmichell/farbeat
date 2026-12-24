// Which social sign-in buttons to show. Pure; the screens pass process.env values in (Metro inlines EXPO_PUBLIC_* only for literal reads).
// Env values: '' / unset = hidden, 'on' = real handler, 'preview' = button renders but tapping shows a "not set up yet" message.
// Dev default: in __DEV__ with EXPO_PUBLIC_AUTH_GOOGLE unset, Android shows Google as 'preview' so the design is visible.
// The real sign-in lives in authActions.ts and googleSignIn.ts.
export type Provider = 'apple' | 'google';
export type ProviderMode = 'on' | 'preview';
export type ProviderOption = { provider: Provider; mode: ProviderMode };
export type AuthEnv = { EXPO_PUBLIC_AUTH_APPLE?: string; EXPO_PUBLIC_AUTH_GOOGLE?: string };

const mode = (v: string | undefined): ProviderMode | null => (v === 'on' || v === 'preview' ? v : null);

export function availableProviders(platform: string, env: AuthEnv, isDev = false): ProviderOption[] {
  const out: ProviderOption[] = [];
  if (platform === 'ios') {
    const a = mode(env.EXPO_PUBLIC_AUTH_APPLE);
    if (a) out.push({ provider: 'apple', mode: a });
  }
  if (platform === 'ios' || platform === 'android') {
    let g = mode(env.EXPO_PUBLIC_AUTH_GOOGLE);
    if (!g && isDev && platform === 'android' && env.EXPO_PUBLIC_AUTH_GOOGLE === undefined) g = 'preview';
    if (g) out.push({ provider: 'google', mode: g });
  }
  // App Review 4.8: on iOS, Google may only ship alongside Sign in with Apple.
  // PRE-LAUNCH TODO: add expo-apple-authentication and set EXPO_PUBLIC_AUTH_APPLE=on before enabling Google on iOS.
  if (platform === 'ios' && !out.some((o) => o.provider === 'apple')) return [];
  return out;
}

export const NOT_SET_UP_MSG: Record<Provider, string> = {
  apple: "Apple sign-in isn't set up in this build yet.",
  google: "Google sign-in isn't set up in this build yet.",
};

export const APPLE_RELAY_DOMAIN = '@privaterelay.appleid.com';
export const isAppleRelay = (email?: string | null) => !!email && email.toLowerCase().endsWith(APPLE_RELAY_DOMAIN);

/** Edge screen: Apple hidden email, no couple, brand-new profile -> ask "new here, or already paired?". */
export function needsNewOrPaired(i: { email?: string | null; hasCouple: boolean; profileNew: boolean }): boolean {
  return isAppleRelay(i.email) && !i.hasCouple && i.profileNew;
}

/** Digits only, max 6 ("123 456" -> "123456"). */
export function sanitizeCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

/** Signed-out landing: first-timers see the carousel; people who used the app on this install go straight to Log in. */
export function decideAuthLanding(seenWelcome: boolean): '/(onboarding)/welcome' | '/(onboarding)/log-in' {
  return seenWelcome ? '/(onboarding)/log-in' : '/(onboarding)/welcome';
}

/** Our web client in Google Cloud. Public by design: it is inside every app that uses Google sign-in. The matching secret is only in Supabase. */
export const GOOGLE_WEB_CLIENT_ID = '570517494833-nlhg6gfe3v7hk8lm83vsr626elm8ruf5.apps.googleusercontent.com';

export type GoogleProblem = 'cancelled' | 'noAccount' | 'noPlay' | 'failed';
/** What went wrong, from the codes react-native-nitro-google-signin throws. */
export function googleProblem(e: unknown): GoogleProblem {
  const code = (e as { code?: string } | null)?.code;
  return code === 'SIGN_IN_CANCELLED' ? 'cancelled' : code === 'PLAY_SERVICES_NOT_AVAILABLE' ? 'noPlay' : 'failed';
}
