// Re-register this device's Expo push token after every sign-in (reinstall = new token). Never prompts for permission:
// the ask lives in notifications.ts / NotificationsPrompt.
// R15-30: Android delivers data-only (silent) pushes without POST_NOTIFICATIONS, and the home-screen widgets refresh
// from them (widgetBackground.ts). So Android registers even when notifications are off; the OS just never shows the
// alert pushes. iOS still waits for permission (it has no background widget refresh task).
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { supabase } from './supabase';

export type PushResult =
  | { ok: true; token: string }
  | { ok: false; reason: 'not_granted' | 'no_token' | 'save_failed' | 'error'; error?: unknown };

const projectId = () => (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;

/** The Android notification category the server sends to. Without it Android files alerts under "Miscellaneous" and shows no banner (QA-P2-189). */
export async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', { name: 'Farbeat', importance: Notifications.AndroidImportance.HIGH });
}

// userId is kept for call-site compatibility; the server derives the owner from the session (register_push_token).
export async function registerPushIfGranted(_userId?: string): Promise<PushResult> {
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && Platform.OS !== 'android') return { ok: false, reason: 'not_granted' };
    // Here as well as in the prompt: Android 12 and older never prompts, and a permission given elsewhere skips it.
    await ensureAndroidChannel().catch(() => {}); // never a reason to skip registering
    const pid = projectId();
    const { data: token } = await Notifications.getExpoPushTokenAsync(pid ? { projectId: pid } : undefined);
    if (!token) { console.warn('[push] no token returned'); return { ok: false, reason: 'no_token' }; }
    const platform = Platform.OS === 'ios' ? 'ios' : 'android';
    // SECURITY DEFINER RPC: moves the token to this user and removes it from any other account on the device.
    const { error } = await supabase.rpc('register_push_token', { p_token: token, p_platform: platform });
    if (error) { console.warn('[push] saving token failed', error.message); return { ok: false, reason: 'save_failed', error }; }
    return { ok: true, token };
  } catch (e) {
    console.warn('[push] registration failed (simulator, missing Google services, offline?); retried on next launch', e);
    return { ok: false, reason: 'error', error: e };
  }
}

/** Delete this device's push token row (call before signOut so a signed-out phone gets no pushes). Best effort. */
export async function unregisterPush(): Promise<void> {
  try {
    const pid = projectId();
    const { data: token } = await Notifications.getExpoPushTokenAsync(pid ? { projectId: pid } : undefined);
    if (!token) return;
    await supabase.from('push_tokens').delete().eq('token', token);
  } catch (e) {
    console.warn('[push] unregister skipped', e);
  }
}
