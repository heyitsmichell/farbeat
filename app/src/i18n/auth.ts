// Copy for signing in with Google (and later Apple).
export const auth = {
  signingIn: 'Signing you in…',
  connecting: 'Connecting…',
  google: {
    failed: 'Google sign-in didn’t work this time. Try again, or use your email.',
    noAccount: 'There’s no Google account on this phone yet. Add one in your phone’s settings, or use your email.',
    noPlay: 'This phone can’t use Google sign-in. Use your email instead.',
    taken: 'That Google account already opens another Farbeat space. Pick a different one.',
    linkFailed: 'We couldn’t connect Google this time. Please try again.',
  },
} as const;
