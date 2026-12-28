// The phone's own Google sheet (Android Credential Manager). It returns an ID token that our server checks.
// Nonce: Google puts the hash inside the token, the server gets the raw value, so a stolen token can't be used again.
import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import { GOOGLE_WEB_CLIENT_ID, googleProblem, type GoogleProblem } from './authProviders';

export type GooglePick = { token: string; nonce: string } | { problem: GoogleProblem };

export async function pickGoogleAccount(): Promise<GooglePick> {
  try {
    // Loaded only here: iPhone builds don't contain the native part.
    const { GoogleOneTapSignIn: google } = require('react-native-nitro-google-signin') as typeof import('react-native-nitro-google-signin');
    const nonce = Crypto.randomUUID() + Crypto.randomUUID();
    google.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, nonce: await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce) });
    await google.checkPlayServices();
    const r = await google.presentExplicitSignIn();
    if (r.type === 'cancelled') return { problem: 'cancelled' };
    if (r.type === 'noSavedCredentialFound') return { problem: 'noAccount' };
    const token = r.data?.idToken;
    // The library remembers the Google name and email on the phone. Farbeat has its own session, so let it forget.
    await google.signOut().catch(() => {});
    return token ? { token, nonce } : { problem: 'failed' };
  } catch (e) { return { problem: googleProblem(e) }; }
}

/** After Google is disconnected: the phone's account picker drops its last choice. Never fails. */
export async function forgetGoogleAccount(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const { GoogleOneTapSignIn: google } = require('react-native-nitro-google-signin') as typeof import('react-native-nitro-google-signin');
    await google.signOut();
  } catch { /* a build without it, or nothing to forget */ }
}
