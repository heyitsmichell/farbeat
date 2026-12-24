// The days a date can be planned on. Fixed-size chips, so any day can be scrolled to without rendering the rest.
import { useEffect, useRef, useState } from 'react';
import { FlatList, Text, useWindowDimensions } from 'react-native';
import { useT } from '../../i18n';
import { dateKey, weekdayIndex } from '../../lib/dates';
import type { DateParts } from '../../lib/visitLogic';
import { dayText } from '../visit/format';
import { PressableScale } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export function DateDayStrip({ days, selected, onSelect }: { days: DateParts[]; selected: string; onSelect: (d: DateParts) => void }) {
  const { c } = useTheme();
  const t = useT();
  const scale = Math.min(Math.max(useWindowDimensions().fontScale, 1), 1.3);
  const width = Math.round(52 * scale);
  const list = useRef<FlatList<DateParts>>(null);
  const [visible, setVisible] = useState(0);
  const index = Math.max(0, days.findIndex((d) => dateKey(d) === selected));
  const step = width + spacing.sm;
  // Once, when the list has a size: afterwards the person is doing the scrolling.
  useEffect(() => {
    if (visible) list.current?.scrollToOffset({ offset: Math.max(0, index * step - visible / 2 + width / 2), animated: false });
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <FlatList ref={list} horizontal data={days} keyExtractor={dateKey} extraData={selected} showsHorizontalScrollIndicator={false}
      getItemLayout={(_, i) => ({ length: step, offset: step * i, index: i })} onLayout={(e) => setVisible(e.nativeEvent.layout.width)} style={{ flexGrow: 0 }}
      renderItem={({ item }) => {
        const on = dateKey(item) === selected;
        return (
          <PressableScale onPress={() => onSelect(item)} accessibilityLabel={dayText(item)} accessibilityState={{ selected: on }} containerStyle={{ width, marginRight: spacing.sm }}
            style={{ minHeight: Math.round(62 * scale), borderRadius: radii.chip, borderWidth: 2, borderColor: on ? c.primary : c.edgeButton, backgroundColor: on ? c.blushTint : c.surface, alignItems: 'center', justifyContent: 'center' }}>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 12, color: on ? c.link : c.textMuted }}>{t(`listen.date.shortWeekdays.${DAY_KEYS[weekdayIndex(item)]}`)}</Text>
            <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 18, color: on ? c.link : c.text }}>{item.d}</Text>
          </PressableScale>
        );
      }} />
  );
}
