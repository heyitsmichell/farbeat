// App status: min version + maintenance switch from public.app_config. Never blocks launch: any failure means "ok".
import { Linking, Platform } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { supabase } from './supabase';
import { prefs } from './mmkv';

export type AppStatus = 'ok' | 'update-required' | 'update-available' | 'maintenance';
export type AppConfigRow = {
  min_version_ios: string | null; min_version_android: string | null;
  latest_version_ios: string | null; latest_version_android: string | null;
  maintenance: boolean | null; maintenance_message: string | null;
};

// TODO(release): placeholder. Put the real App Store numeric ID in before submission; the Play link already uses the real package id.
export const IOS_APP_STORE_ID = '0000000000';
export const IOS_STORE_URL = `https://apps.apple.com/app/id${IOS_APP_STORE_ID}`;
export const ANDROID_STORE_URL = 'https://play.google.com/store/apps/details?id=app.farbeat';
export const STORE_URL = Platform.OS === 'ios' ? IOS_STORE_URL : ANDROID_STORE_URL;
export const openStore = () => Linking.openURL(STORE_URL).catch(() => {});

/** Dotted numeric compare (1.10.0 > 1.9.2). Missing parts are 0; non-numeric parts count as 0. Returns -1, 0 or 1. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

export type StatusInput = { config: AppConfigRow | null | undefined; current: string | null | undefined; os: 'ios' | 'android'; skip?: boolean };

/** Pure decision. Maintenance wins, then required, then available. Anything unknown is ok. */
export function decideAppStatus({ config, current, os, skip }: StatusInput): AppStatus {
  if (skip || !config) return 'ok';
  if (config.maintenance) return 'maintenance';
  if (!current) return 'ok';
  const min = os === 'ios' ? config.min_version_ios : config.min_version_android;
  const latest = os === 'ios' ? config.latest_version_ios : config.latest_version_android;
  if (min && compareVersions(current, min) < 0) return 'update-required';
  if (latest && compareVersions(current, latest) < 0) return 'update-available';
  return 'ok';
}

/** Dev builds skip the check unless EXPO_PUBLIC_FORCE_APP_STATUS is set. */
export const shouldSkipCheck = (isDev: boolean, force: string | undefined) => isDev && !force;

export const currentVersion = (): string | null => Constants.expoConfig?.version ?? Constants.nativeApplicationVersion ?? null;

export async function fetchAppConfig(): Promise<AppConfigRow | null> {
  const { data, error } = await supabase.from('app_config').select('min_version_ios,min_version_android,latest_version_ios,latest_version_android,maintenance,maintenance_message').eq('id', 1).maybeSingle();
  if (error) throw error;
  return (data as AppConfigRow | null) ?? null;
}

export function useAppStatus(): { status: AppStatus; message: string | null; latest: string | null; refetch: () => Promise<unknown>; refetching: boolean } {
  const skip = shouldSkipCheck(__DEV__, process.env.EXPO_PUBLIC_FORCE_APP_STATUS);
  const q = useQuery({ queryKey: ['app-config'], queryFn: fetchAppConfig, enabled: !skip, staleTime: 10 * 60_000, retry: 1 });
  const os = Platform.OS === 'ios' ? 'ios' : 'android';
  // On error q.data stays undefined (or the last good value), so a failed check means ok.
  const status = decideAppStatus({ config: q.data, current: currentVersion(), os, skip });
  return { status, message: q.data?.maintenance_message ?? null, latest: (os === 'ios' ? q.data?.latest_version_ios : q.data?.latest_version_android) ?? null, refetch: q.refetch, refetching: q.isRefetching };
}

const SEEN_KEY = 'app_update_prompted_version';
export const hasPromptedFor = (v: string): boolean => { try { return prefs.getString(SEEN_KEY) === v; } catch { return true; } };
export const markPromptedFor = (v: string) => { try { prefs.set(SEEN_KEY, v); } catch { /* best effort */ } };
