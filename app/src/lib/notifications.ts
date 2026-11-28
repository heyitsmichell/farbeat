// Notification permission helpers. Imported by the prompt and by Settings > Notifications (keep these exact names).
import { Linking, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { supabase } from './supabase';
import { registerPushIfGranted } from './pushRegistration';
import { mapPermission, type NotifStatus } from './notificationsLogic';

export type { NotifStatus };

export async function getNotificationStatus(): Promise<NotifStatus> {
  try { return mapPermission(await Notifications.getPermissionsAsync()); } catch { return 'undetermined'; }
}

/** Android channel first (13+ shows the runtime prompt only once a channel exists), then the OS prompt, then register the token. */
export async function requestNotifications(): Promise<NotifStatus> {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', { name: 'Farbeat', importance: Notifications.AndroidImportance.HIGH });
    }
    const status = mapPermission(await Notifications.requestPermissionsAsync());
    if (status === 'granted') {
      const { data } = await supabase.auth.getSession();
      if (data.session) await registerPushIfGranted(data.session.user.id);
    }
    return status;
  } catch (e) {
    console.warn('[push] permission request failed', e);
    return getNotificationStatus();
  }
}

export function openSystemSettings(): Promise<void> {
  return Linking.openSettings();
}
