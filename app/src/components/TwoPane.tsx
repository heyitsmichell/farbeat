// Two panes with an empty gutter on the fold (R15-14). `left` stays at the same tree position so its state survives
// switching between one and two panes; only the gutter and `right` mount/unmount via `showRight`.
import { useCallback, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { CONTENT_MAX } from '../lib/windowClass';
import { leftPaneWidth } from '../lib/twoPane';
import { useFold } from '../lib/useFold';

export function TwoPane({ left, right, showRight, splitX, gutter = 24, keep, onRightY }: { left: React.ReactNode; right: React.ReactNode; showRight: boolean; splitX?: number; gutter?: number;
  /** For content with inputs, inside a ScrollView: `right` stays mounted and goes under `left` when there is one column. */
  keep?: boolean; onRightY?: (y: number) => void }) {
  const { width } = useWindowDimensions();
  const ref = useRef<any>(null);
  const [x, setX] = useState<number | null>(null);
  const measure = useCallback(() => { ref.current?.measureInWindow((wx: number) => setX((p) => (p === wx ? p : wx))); }, []);
  // On a book foldable the gutter sits on the real hinge (and is at least as wide as it); elsewhere on the window centre.
  const fold = useFold();
  const g = Math.max(gutter, fold.hingeX != null ? fold.state?.bounds?.width ?? 0 : 0);
  const lw = showRight ? leftPaneWidth(splitX ?? fold.hingeX ?? width / 2, g, x) : null;
  // R15-54: until the container is measured the split is a plain 50/50 of the container (not of the window), then it
  // jumps ~50 dp to the window centre; keep the two panes invisible for that first frame.
  return (
    <View ref={ref} onLayout={measure} style={{ flex: keep ? undefined : 1, flexDirection: keep && !showRight ? 'column' : 'row', justifyContent: keep && !showRight ? 'flex-start' : 'center', opacity: showRight && x == null ? 0 : 1 }}>
      <View style={showRight ? (lw != null ? { width: lw } : { flex: 1 }) : keep ? undefined : { flex: 1, maxWidth: CONTENT_MAX }}>{left}</View>
      {showRight ? <View style={{ width: g }} /> : null}
      {showRight || keep ? <View onLayout={onRightY ? (e) => onRightY(e.nativeEvent.layout.y) : undefined} style={showRight ? { flex: 1 } : undefined}>{right}</View> : null}
    </View>
  );
}
