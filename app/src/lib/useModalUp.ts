import { useEffect, useRef, useSyncExternalStore } from 'react';
import { onUpChange, sheetsMustClose, startUp, stopUp } from './sheetMotion';

/** For a plain RN Modal: counts it like a sheet, and closes it before the app changes pages under it. */
export function useModalUp(visible: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  const mustClose = useSyncExternalStore(onUpChange, sheetsMustClose);
  // The cleanup runs after the commit that took the Modal away.
  useEffect(() => {
    if (!visible) return;
    const self = {};
    startUp(self);
    return () => stopUp(self);
  }, [visible]);
  useEffect(() => { if (visible && mustClose) latest.current(); }, [visible, mustClose]);
}
