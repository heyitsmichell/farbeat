// Re-register this device's Expo push token after every sign-in (reinstall = new token). Never prompts for permission:
// the notification ask happens at a moment of value elsewhere; this only registers when it was already granted.
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { supabase } from './supabase';

export async function registerPushIfGranted(userId: string): Promise<void> {
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return;
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    if (!token) return;
    const platform = Platform.OS === 'ios' ? 'ios' : 'android';
    await supabase.from('push_tokens').upsert({ user_id: userId, token, platform }, { onConflict: 'user_id,token' });
  } catch (e) {
    console.warn('[push] registration skipped', e); // simulator, no Google services, offline: retried on the next launch
  }
}

/** Delete this device's push token row (call before signOut so a signed-out phone gets no pushes). Best effort. */
export async function unregisterPush(): Promise<void> {
  try {
    const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ?? Constants.easConfig?.projectId;
    const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    if (!token) return;
    await supabase.from('push_tokens').delete().eq('token', token);
  } catch (e) {
    console.warn('[push] unregister skipped', e);
  }
}
