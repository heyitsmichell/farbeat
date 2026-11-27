// Pure root-gate routing. Returns the route to replace to, or null to stay put.
export type GateInput = {
  loading: boolean;
  signedIn: boolean;
  profileReady: boolean; // own profile fetched successfully (an error must not force setup)
  needsProfile: boolean;
  coupleReady: boolean; // couple query settled
  coupleActive: boolean;
  segments: string[];
  welcomePending?: boolean; // first sign-in on this install for an account that already had a couple
  seenWelcome?: boolean; // this install has shown the welcome carousel / had a sign-in: signed-out users go straight to Log in
  askNewOrPaired?: boolean; // Apple hidden-email user, no couple, brand-new profile, not yet answered
};
export const ROUTES = {
  welcome: '/(onboarding)/welcome', logIn: '/(onboarding)/log-in', aboutYou: '/(onboarding)/about-you', pair: '/(onboarding)/pair',
  newOrPaired: '/(onboarding)/new-or-paired', tabs: '/(tabs)', welcomeBack: '/welcome-back',
} as const;
/** Onboarding leaves that belong to the signed-out flow. */
export const AUTH_LEAVES = ['welcome', 'sign-up', 'log-in', 'email', 'code'];

export function decideRoute(g: GateInput): string | null {
  if (g.loading) return null;
  const inOnboarding = g.segments[0] === '(onboarding)';
  const leaf = g.segments[1];
  const inAuth = inOnboarding && AUTH_LEAVES.includes(leaf);
  if (!g.signedIn) return inAuth ? null : g.seenWelcome ? ROUTES.logIn : ROUTES.welcome;
  if (!g.profileReady || !g.coupleReady) return null;
  if (g.needsProfile) {
    if (g.askNewOrPaired) return inOnboarding && leaf === 'new-or-paired' ? null : ROUTES.newOrPaired;
    return inOnboarding && leaf === 'about-you' ? null : ROUTES.aboutYou;
  }
  if (g.coupleActive && g.welcomePending) return g.segments[0] === 'welcome-back' ? null : ROUTES.welcomeBack;
  if (g.coupleActive) return inOnboarding ? ROUTES.tabs : null;
  // unpaired / pending
  if (!inOnboarding || leaf === 'about-you' || leaf === 'new-or-paired' || inAuth) return ROUTES.pair;
  return null;
}
