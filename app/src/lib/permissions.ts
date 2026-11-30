// One place to read and ask for OS permissions. 'blocked' = denied and the system will not ask again.
import { Linking } from 'react-native';
import * as Notifications from 'expo-notifications';
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';

export type PermissionKind = 'notifications' | 'microphone';
export type PermissionState = 'granted' | 'denied' | 'undetermined' | 'blocked';

type Raw = { granted?: boolean; status?: string; canAskAgain?: boolean } | null | undefined;

export function mapState(p: Raw): PermissionState {
  if (p?.granted || p?.status === 'granted') return 'granted';
  if (p?.status === 'denied') return p.canAskAgain === false ? 'blocked' : 'denied';
  return 'undetermined';
}

export async function getPermission(kind: PermissionKind): Promise<PermissionState> {
  try {
    return mapState(kind === 'notifications' ? await Notifications.getPermissionsAsync() : await getRecordingPermissionsAsync());
  } catch { return 'undetermined'; }
}

export async function requestPermission(kind: PermissionKind): Promise<PermissionState> {
  try {
    return mapState(kind === 'notifications' ? await Notifications.requestPermissionsAsync() : await requestRecordingPermissionsAsync());
  } catch { return getPermission(kind); }
}

export function openAppSettings(): Promise<void> {
  return Linking.openSettings();
}

/** What the record button does for a given microphone state. */
export function voiceGate(s: PermissionState): 'record' | 'pre-ask' | 'denied' {
  if (s === 'granted') return 'record';
  // 'denied' still lets us ask again (Android after a "Don't allow" or a revoke): explain first, then ask (R8-AND-02).
  // Only 'blocked' (can't ask again) needs the Open Settings screen.
  if (s === 'undetermined' || s === 'denied') return 'pre-ask';
  return 'denied';
}
