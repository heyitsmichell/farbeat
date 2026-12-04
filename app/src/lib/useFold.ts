// R15-14: where a foldable's hinge is and its posture. null on iOS, non-foldables and when the native module is missing.
import { useEffect, useState } from 'react';
import { getFoldState, subscribeFoldState, type FoldState } from '../../modules/fold-state';

export type { FoldState };
export type Fold = {
  state: FoldState | null;
  /** Half-opened with a horizontal hinge (laptop / tabletop posture). */
  tabletop: boolean;
  /** Vertical hinge that separates the screen or is half-opened (book posture). */
  book: boolean;
  /** Centre x (dp) of a vertical hinge, else null. */
  hingeX: number | null;
};

/** Pure derivation, exported for tests. A state with no posture counts as no fold. */
export function deriveFold(s: FoldState | null): Fold {
  const st = s && s.posture ? s : null;
  const tabletop = !!st && st.posture === 'half-opened' && st.orientation === 'horizontal';
  const book = !!st && st.orientation === 'vertical' && (st.separating || st.posture === 'half-opened');
  const hingeX = st && st.orientation === 'vertical' && st.bounds ? st.bounds.x + st.bounds.width / 2 : null;
  return { state: st, tabletop, book, hingeX };
}

export function useFold(): Fold {
  const [state, setState] = useState<FoldState | null>(() => getFoldState());
  useEffect(() => {
    try { setState(getFoldState()); } catch { /* ignore */ }
    return subscribeFoldState((s) => setState(s));
  }, []);
  return deriveFold(state);
}
