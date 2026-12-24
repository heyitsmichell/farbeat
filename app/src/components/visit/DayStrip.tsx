// The days of a visit: a row of chips on a phone, a list on a wide window. Both only render what is near.
import { useEffect, useRef, useState } from 'react';
import { FlatList, Text, View, useWindowDimensions } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { chipParts, dayA11yLabel, dayScrollOffset, ideaCount, shortDay } from '../../lib/visitDays';
import { PressableScale } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';

export type DayRow = { key: string; ideas: number; goodbye: boolean; arrive: string | null };
type Props = { days: DayRow[]; selected: string; onSelect: (key: string) => void };

/** Keeps the chosen day in view. Rows have a fixed size, so any index can be reached without rendering the rest. */
function useKeepInView(days: DayRow[], selected: string, size: number, gap: number, padStart: number, padEnd: number) {
  const list = useRef<FlatList<DayRow>>(null);
  const reduce = useReducedMotion();
  const [visible, setVisible] = useState(0); // the list's own width or height, from onLayout
  const placed = useRef(false);
  const index = Math.max(0, days.findIndex((d) => d.key === selected));
  const offset = dayScrollOffset({ index, size, gap, visible, count: days.length, padStart, padEnd });
  useEffect(() => {
    if (offset === null) return;
    list.current?.scrollToOffset({ offset, animated: placed.current && !reduce });
    placed.current = true;
  }, [offset, visible, reduce]);
  const getItemLayout = (_: unknown, i: number) => ({ length: size + gap, offset: (size + gap) * i, index: i });
  return { list, setVisible, getItemLayout };
}

export function DayStrip({ days, selected, onSelect }: Props) {
  const { c } = useTheme();
  const scale = Math.min(Math.max(useWindowDimensions().fontScale, 1), 1.3);
  const width = Math.round(54 * scale);
  const { list, setVisible, getItemLayout } = useKeepInView(days, selected, width, spacing.sm, spacing.lg, spacing.lg);
  return (
    <FlatList ref={list} horizontal data={days} keyExtractor={(d) => d.key} extraData={selected}
      getItemLayout={getItemLayout} onLayout={(e) => setVisible(e.nativeEvent.layout.width)} showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, marginHorizontal: -spacing.lg }} contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.xs }}
      renderItem={({ item }) => {
        const on = item.key === selected;
        const { weekday, date } = chipParts(item.key);
        return (
          <PressableScale onPress={() => onSelect(item.key)} accessibilityLabel={dayA11yLabel(item.key, item)} accessibilityState={{ selected: on }}
            containerStyle={{ width, marginRight: spacing.sm }}
            style={{ minHeight: Math.round(68 * scale), borderRadius: radii.chip, borderWidth: 2, borderColor: on ? c.primary : c.edgeButton, backgroundColor: on ? c.primary : c.surface, alignItems: 'center', justifyContent: 'center' }}>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 13, color: on ? c.onPrimary : c.textMuted }}>{weekday}</Text>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.number, fontSize: 22, color: on ? c.onPrimary : c.text }}>{date}</Text>
          </PressableScale>
        );
      }} />
  );
}

export function DayList({ days, selected, onSelect, footer }: Props & { footer?: React.ReactElement | null }) {
  const { c } = useTheme();
  const scale = Math.min(Math.max(useWindowDimensions().fontScale, 1), 1.6);
  const height = Math.round(54 * scale);
  const [footerHeight, setFooterHeight] = useState(0);
  const { list, setVisible, getItemLayout } = useKeepInView(days, selected, height, spacing.sm, 0, spacing.lg + (footer ? footerHeight : 0));
  return (
    <FlatList ref={list} data={days} keyExtractor={(d) => d.key} extraData={selected}
      getItemLayout={getItemLayout} onLayout={(e) => setVisible(e.nativeEvent.layout.height)} showsVerticalScrollIndicator={false}
      style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: spacing.lg }} ListFooterComponent={footer ? <View onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}>{footer}</View> : undefined}
      renderItem={({ item }) => {
        const on = item.key === selected;
        const aside = [item.arrive, item.ideas ? ideaCount(item.ideas) : null, item.goodbye ? 'Goodbye day' : null].filter(Boolean).join(' · ');
        const label = [dayA11yLabel(item.key, item), item.arrive].filter(Boolean).join(', ');
        return (
          <PressableScale onPress={() => onSelect(item.key)} accessibilityLabel={label} accessibilityState={{ selected: on }}
            containerStyle={{ marginBottom: spacing.sm }}
            style={{ height, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, borderRadius: radii.md, borderWidth: 2, borderColor: on ? c.primary : c.edgeButton, backgroundColor: on ? c.blushTint : c.surface }}>
            <View style={{ flexShrink: 0 }}>
              <Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.bold, fontSize: 15, color: on ? c.link : c.text }}>{shortDay(item.key)}</Text>
            </View>
            <Text maxFontSizeMultiplier={1.6} numberOfLines={2} style={{ flex: 1, textAlign: 'right', fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{aside}</Text>
          </PressableScale>
        );
      }} />
  );
}
