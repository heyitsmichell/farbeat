// Date and time for Arrive or Leave. Edits a wall-clock value in the place's zone; nothing is kept until Done.
import { useEffect, useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { Button, PressableScale } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { setMeridiem, stepHour, stepMinute, toParts } from '../../lib/timePicker';
import { shiftDate, stepDateField, type VisitParts } from '../../lib/visitLogic';
import { Sheet } from './Sheet';
import { MONTHS, dayText, timeText } from './format';

const pad = (n: number) => String(n).padStart(2, '0');

function Step({ label, value, onStep }: { label: string; value: string; onStep: (d: 1 | -1) => void }) {
  const { c } = useTheme();
  const wide = useWindowDimensions().fontScale >= 1.35;
  const size = wide ? 48 : 44;
  const btn = (d: 1 | -1) => (
    <Pressable onPress={() => onStep(d)} accessibilityRole="button" accessibilityLabel={`${d === 1 ? 'Later' : 'Earlier'} ${label.toLowerCase()}`}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: wide ? c.surface : c.glow, alignItems: 'center', justifyContent: 'center' }}>
      {d === 1 ? <ChevronUp size={22} color={c.link} /> : <ChevronDown size={22} color={c.link} />}
    </Pressable>
  );
  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      style={{ flexDirection: wide ? 'row' : 'column', alignItems: 'center', gap: spacing.xs, backgroundColor: c.surfaceAlt, borderRadius: radii.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, minWidth: 84 }}>
      <Text maxFontSizeMultiplier={1.6} style={{ flex: wide ? 1 : undefined, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: c.textMuted }}>{label}</Text>
      {btn(wide ? -1 : 1)}
      <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.bold, fontSize: 22, color: c.text, minWidth: wide ? 84 : undefined, textAlign: 'center' }}>{value}</Text>
      {btn(wide ? 1 : -1)}
    </View>
  );
}

export function DateSheet({ visible, title, value, zoneNote, use24, onDone, onClear, clearTitle = 'Not sure yet', onCancel }: {
  visible: boolean; title: string; value: VisitParts; zoneNote: string; use24: boolean;
  onDone: (p: VisitParts) => void; onClear?: () => void; clearTitle?: string; onCancel: () => void;
}) {
  const { c } = useTheme();
  const wide = useWindowDimensions().fontScale >= 1.35;
  const [p, setP] = useState(value);
  // Only when the sheet opens: a re-render underneath must not reset what is being picked.
  useEffect(() => { if (visible) setP(value); }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const mins = p.hour * 60 + p.minute;
  const t = toParts(mins, use24);
  const setMins = (m: number) => setP((q) => ({ ...q, hour: Math.floor(m / 60), minute: m % 60 }));
  const row = { flexDirection: wide ? 'column' : 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center', alignItems: wide ? 'stretch' : 'center' } as const;
  const pill = { minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' } as const;
  return (
    <Sheet visible={visible} title={title} onClose={onCancel}>
      <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.bold, fontSize: 20, color: c.text, textAlign: 'center' }}>{`${dayText(p)}, ${timeText(p, use24)}`}</Text>
      <View style={row}>
        <Step label="MONTH" value={MONTHS[p.m - 1]} onStep={(d) => setP((q) => ({ ...q, ...stepDateField(q, 'm', d) }))} />
        <Step label="DAY" value={String(p.d)} onStep={(d) => setP((q) => ({ ...q, ...stepDateField(q, 'd', d) }))} />
        <Step label="YEAR" value={String(p.y)} onStep={(d) => setP((q) => ({ ...q, ...stepDateField(q, 'y', d) }))} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' }}>
        {([['+1 week', { days: 7 }], ['+2 weeks', { days: 14 }], ['+1 month', { months: 1 }]] as const).map(([label, by]) => (
          <PressableScale key={label} onPress={() => setP((q) => ({ ...q, ...shiftDate(q, by) }))} accessibilityLabel={`Move the date ${label.slice(1)} later`} containerStyle={wide ? { flexGrow: 1 } : undefined} style={pill}>
            <Text maxFontSizeMultiplier={1.75} style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link }}>{label}</Text>
          </PressableScale>
        ))}
      </View>
      {zoneNote ? <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted, textAlign: 'center' }}>{zoneNote}</Text> : null}
      <View style={row}>
        <Step label="HOUR" value={use24 ? pad(t.hour) : String(t.hour)} onStep={(d) => setMins(stepHour(mins, d, use24))} />
        <Step label="MINUTE" value={pad(t.minute)} onStep={(d) => setMins(stepMinute(mins, d))} />
        {!use24 ? <View style={{ flexDirection: 'row', gap: spacing.sm }}>{(['am', 'pm'] as const).map((m) => (
          <PressableScale key={m} onPress={() => setMins(setMeridiem(mins, m))} accessibilityLabel={m.toUpperCase()} accessibilityState={{ selected: t.meridiem === m }}
            containerStyle={wide ? { flex: 1 } : undefined} style={{ minWidth: 56, minHeight: 48, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: t.meridiem === m ? c.primary : c.surfaceAlt }}>
            <Text maxFontSizeMultiplier={1.75} style={{ fontFamily: fonts.bold, fontSize: 16, color: t.meridiem === m ? c.onPrimary : c.text }}>{m}</Text>
          </PressableScale>
        ))}</View> : null}
      </View>
      <View style={{ paddingBottom: wide ? spacing.md : 0 }}>
        <Button title="Done" onPress={() => onDone(p)} />
        {onClear ? <Button title={clearTitle} variant="ghost" onPress={onClear} /> : null}
        <Button title="Cancel" variant="ghost" onPress={onCancel} />
      </View>
    </Sheet>
  );
}
