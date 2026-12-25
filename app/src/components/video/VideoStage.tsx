// Picture and words of a video page. One element tree for every posture: only styles change, so folding never remounts the
// picture, the player or a typed note. On phones the page's own ScrollView scrolls; side by side and on a table the words do.
import { useRef, type ComponentRef, type RefObject } from 'react';
import { ScrollView, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTopWhenLocked } from '../../lib/useTopWhenLocked';
import { useFold } from '../../lib/useFold';
import { TABLE_MAX, videoLayout, type VideoLayout } from '../../lib/videoLogic';
import { useWindowClass } from '../../lib/windowClass';
import { spacing } from '../../theme/tokens';

export function useVideoLayout(): VideoLayout {
  const { cls, width } = useWindowClass();
  const { fontScale } = useWindowDimensions();
  const fold = useFold();
  const insets = useSafeAreaInsets();
  return videoLayout({ width, cls, fontScale, insets, fold: { tabletop: fold.tabletop, book: fold.book, hingeX: fold.hingeX, bounds: fold.state?.bounds ?? null } });
}

/** The picture's own size: a set height in a column, its slot's height on a table, else it fills the space. */
export const pictureSize = (l: VideoLayout, columnHeight: number): ViewStyle =>
  l.kind === 'column' ? { height: columnHeight } : l.kind === 'side' ? { flex: 1, maxHeight: Math.round(l.left * 1.1) } : { height: '100%' };

export function VideoStage({ layout, picture, tableHeight, sideStyle, scrollRef, onScroll, children }: {
  layout: VideoLayout; picture: React.ReactNode;
  /** Height of the picture's slot on a table. */
  tableHeight: number;
  /** Extra style for the words when they sit beside the picture. */
  sideStyle?: ViewStyle;
  scrollRef?: RefObject<ComponentRef<typeof ScrollView> | null>; onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void; children: React.ReactNode;
}) {
  const column = layout.kind === 'column';
  const own = useRef<ComponentRef<typeof ScrollView>>(null);
  const words = scrollRef ?? own;
  useTopWhenLocked(column, words); // in a column the page scrolls, not the words
  return (
    <View style={column ? { flexGrow: 1, gap: spacing.md } : layout.kind === 'side' ? { flex: 1, flexDirection: 'row', gap: layout.gap } : { flex: 1 }}>
      <View style={layout.kind === 'side' ? { width: layout.left } : layout.kind === 'table' ? { height: tableHeight, overflow: 'hidden' } : undefined}>{picture}</View>
      <ScrollView ref={words} onScroll={onScroll} scrollEventThrottle={32} scrollEnabled={!column} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        style={column ? { flexGrow: 1, flexShrink: 0, overflow: 'visible' } : layout.kind === 'side' ? { flexGrow: 0, width: layout.right } : { flex: 1, marginTop: layout.band }}
        contentContainerStyle={[{ flexGrow: 1, gap: spacing.md }, layout.kind === 'side' ? sideStyle : null,
          layout.kind === 'table' ? { width: '100%', maxWidth: TABLE_MAX + spacing.lg * 2, alignSelf: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md } : null]}>
        {children}
      </ScrollView>
    </View>
  );
}
