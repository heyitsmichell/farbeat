// Leaving a screen that guards unsaved changes. Prevention has to be off before the navigation runs: navigating
// from inside the usePreventRemove callback while it still prevents loops until React gives up.
import { useCallback, useEffect, useState } from 'react';
import { BackHandler } from 'react-native';
import { router, useNavigation, usePreventRemove } from 'expo-router';

type Action = Parameters<NonNullable<Parameters<typeof usePreventRemove>[1]>>[0]['data']['action'];

/** `onBlocked` gets a `discard` that lets the blocked navigation through. The returned `leave` runs `go` unguarded. */
export function useReleasedExit(dirty: boolean, onBlocked: (discard: () => void) => void) {
  const navigation = useNavigation();
  const [exit, setExit] = useState<{ go: () => void } | null>(null);
  const leave = useCallback((go: () => void) => setExit({ go }), []);
  usePreventRemove(dirty && !exit, ({ data }: { data: { action: Action } }) => onBlocked(() => leave(() => navigation.dispatch(data.action))));
  // Opened by a link with nothing behind it: Android's Back closes the app without removing a route, so ask here.
  useEffect(() => {
    if (!dirty || exit) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!navigation.isFocused() || navigation.canGoBack()) return false;
      onBlocked(() => leave(() => router.replace('/')));
      return true;
    });
    return () => sub.remove();
  }, [dirty, exit, navigation, onBlocked, leave]);
  // A tick later, so the navigator has rendered without the prevention.
  useEffect(() => {
    if (!exit) return;
    const t = setTimeout(exit.go, 0);
    return () => clearTimeout(t);
  }, [exit]);
  return leave;
}
