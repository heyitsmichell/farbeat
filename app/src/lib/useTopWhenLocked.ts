import { useEffect, type RefObject } from 'react';

/** A scroller that is turned off keeps its offset, out of reach: put it back to the top (QA-P2-248). */
export function useTopWhenLocked(locked: boolean, scroller: RefObject<{ scrollTo: (o: { y: number; animated: boolean }) => void } | null>) {
  useEffect(() => {
    if (locked) scroller.current?.scrollTo({ y: 0, animated: false });
  }, [locked, scroller]);
}
