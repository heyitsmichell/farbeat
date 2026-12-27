// The one check shared by every place that shows something received. See sensitiveStore.ts.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useAuth } from './AppProvider';
import { copyOf, sensitive } from './checkedCopies';
import { isOwnPath, type Kind } from './sensitiveStore';

export { sensitive };

let watching = false;
const subscribe = (f: () => void) => {
  if (!watching) { watching = true; AppState?.addEventListener?.('change', (s) => { if (s === 'active') sensitive.refresh(); }); }
  return sensitive.subscribe(f);
};

export const useSensitiveVersion = () => useSyncExternalStore(subscribe, sensitive.version);

export function useSensitive(itemId: string | null, localUri: string | null, kind: Kind) {
  const version = useSensitiveVersion();
  useEffect(() => { if (itemId && localUri) sensitive.start(itemId, localUri, kind); }, [itemId, localUri, kind, version]);
  return {
    state: itemId ? sensitive.state(itemId) : ('clear' as const),
    canShow: !itemId || sensitive.policy() !== 'descriptive',
    show: () => { if (itemId) sensitive.show(itemId); },
  };
}

/**
 * A file from the server, ready to show: `uri` stays null until it may be shown.
 * `own` things and policy 'off' pass straight through, with no download and no check.
 */
export function useCheckedMedia(path: string | null | undefined, source: string | (() => Promise<string>) | null | undefined, kind: Kind = 'image', own?: boolean) {
  const myId = useAuth().session?.user.id;
  const item = path && !(own ?? isOwnPath(path, myId)) && sensitive.policy() !== 'off' ? path : null;
  const [local, setLocal] = useState<{ id: string; uri: string } | null>(null);
  const have = local && local.id === item ? local.uri : null;
  const s = useSensitive(item, have, kind);
  const fetchable = !!source;
  useEffect(() => {
    if (!item || !source || have || s.state !== 'checking') return;
    let on = true;
    copyOf(item, source).then((uri) => { if (on) setLocal({ id: item, uri }); }, () => { if (on) sensitive.fail(item); });
    return () => { on = false; };
    // A new signed link for the same file needs no new copy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item, fetchable, have, s.state]);
  const plain = typeof source === 'string' ? source : null;
  return { ...s, checked: !!item, uri: !item ? plain : s.state === 'clear' ? have ?? plain : null, local: have };
}
