// The status bar. Android follows <StatusBar>. iOS in this app ignores it and reads the style from the native screen, so
// there a page also records its style and the root Stack hands it to that screen (QA-P2-247).
import { useCallback, useLayoutEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { useRoute } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

type Style = 'light' | 'dark';
const pages = new Map<string, Style>(); // route key -> a style other than the theme's
const subs = new Set<() => void>();
let version = 0;
const changed = () => { version++; subs.forEach((f) => f()); };
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const getVersion = () => version;

/** For the root Stack's screenOptions: each screen gets its page's style, else the theme's. Nothing on Android. */
export function useStatusBarOptions(themed: Style) {
  const v = useSyncExternalStore(subscribe, getVersion);
  // `v` makes a new function when a page changes its style, so the navigator reads the options again.
  return useCallback((routeKey: string): { statusBarStyle?: Style } => (Platform.OS === 'ios' && v >= 0 ? { statusBarStyle: pages.get(routeKey) ?? themed } : {}), [themed, v]);
}

/** For a page in the root Stack whose status bar does not follow the theme. */
export function AppStatusBar({ style }: { style: Style }) {
  const { key } = useRoute();
  useLayoutEffect(() => {
    pages.set(key, style); changed();
    return () => { pages.delete(key); changed(); };
  }, [key, style]);
  return <StatusBar style={style} />;
}
