// Bottom sheet time picker for bedtime / wake time (QA-O38). Hour + minute steppers, am/pm in 12-hour mode.
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { PressableScale } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';
import { useReducedMotion } from 'react-native-reanimated';
import { t } from '../i18n';
import { formatClockMinutes } from '../lib/clockFormat';
import { Meridiem, setMeridiem, stepHour, stepMinute, toParts } from '../lib/timePicker';

export type TimePickerKind = 'bedtime' | 'wake' | 'date';
const COPY = {
  bedtime: { title: 'Bedtime', sub: 'No buzzing from here until you wake.', quick: [22 * 60 + 30, 23 * 60 + 30, 30] },
  date: { get title() { return t('dates.timeSheet'); }, get sub() { return t('dates.timeSheetSub'); }, quick: [19 * 60, 20 * 60, 21 * 60] },
  wake: { title: 'Wake up', sub: 'We’ll stay quiet until then.', quick: [6 * 60 + 30, 7 * 60 + 30, 8 * 60 + 30] },
};
const pad = (n: number) => String(n).padStart(2, '0');

function Stepper({ label, value, onStep }: { label: string; value: string; onStep: (d: 1 | -1) => void }) {
  const { c } = useTheme();
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => { if (timer.current) { clearInterval(timer.current); timer.current = null; } };
  useEffect(() => stop, []);
  const stepRef = useRef(onStep); stepRef.current = onStep;
  const start = (d: 1 | -1) => { stop(); stepRef.current(d); timer.current = setInterval(() => stepRef.current(d), 150); };
  const btn = (d: 1 | -1) => (
    <Pressable
      onPressIn={() => start(d)} onPressOut={stop}
      accessibilityRole="button" accessibilityLabel={`${d === 1 ? 'Increase' : 'Decrease'} ${label.toLowerCase()}`}
      style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.glow, alignItems: 'center', justifyContent: 'center' }}>
      {d === 1 ? <ChevronUp size={22} color={c.link} /> : <ChevronDown size={22} color={c.link} />}
    </Pressable>
  );
  return (
    <View
      accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onStep(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      style={{ alignItems: 'center', gap: spacing.xs, backgroundColor: c.surfaceAlt, borderRadius: radii.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, minWidth: 92 }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: c.textMuted }}>{label}</Text>
      {btn(1)}
      <Text style={{ fontFamily: fonts.bold, fontSize: 24, color: c.text }}>{value}</Text>
      {btn(-1)}
    </View>
  );
}

export function TimePickerSheet({ visible, kind, value, use24, onDone, onCancel }: { visible: boolean; kind: TimePickerKind; value: number; use24: boolean; onDone: (mins: number) => void; onCancel: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const [draft, setDraft] = useState(value);
  useEffect(() => { if (visible) setDraft(value); }, [visible, value]);
  const copy = COPY[kind];
  const p = toParts(draft, use24);
  const mer = (m: Meridiem) => {
    const sel = p.meridiem === m;
    return (
      <PressableScale key={m} onPress={() => setDraft((d) => setMeridiem(d, m))} accessibilityLabel={m === 'am' ? 'AM' : 'PM'} accessibilityState={{ selected: sel }}
        style={{ width: 64, height: 48, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: sel ? c.primary : c.surfaceAlt }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: sel ? c.onPrimary : c.text }}>{m}</Text>
      </PressableScale>
    );
  };
  return (
    <Modal visible={visible} transparent animationType={reduce ? 'fade' : 'slide'} onRequestClose={onCancel} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityLabel="Close without saving" accessibilityRole="button" onPress={onCancel} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(59,42,47,0.45)' }} />
        <View accessibilityViewIsModal style={{ backgroundColor: c.surface, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero, paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: Math.max(insets.bottom, 24), gap: spacing.md, alignItems: 'center', borderWidth: 1.5, borderColor: c.edgeRose }}>
          <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: c.edgeRose }} />
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>{copy.title}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 15, color: c.textMuted, textAlign: 'center' }}>{copy.sub}</Text>
          <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.bold, fontSize: 44, color: c.text }}>{formatClockMinutes(draft, use24)}</Text>
          <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
            <Stepper label="HOUR" value={use24 ? pad(p.hour) : String(p.hour)} onStep={(d) => setDraft((m) => stepHour(m, d, use24))} />
            <Stepper label="MINUTE" value={pad(p.minute)} onStep={(d) => setDraft((m) => stepMinute(m, d))} />
            {!use24 ? <View style={{ gap: spacing.sm }}>{(['am', 'pm'] as const).map(mer)}</View> : null}
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', justifyContent: 'center' }}>
            {copy.quick.map((q) => {
              const sel = draft === q;
              return (
                <PressableScale key={q} onPress={() => setDraft(q)} accessibilityLabel={formatClockMinutes(q, use24)} accessibilityState={{ selected: sel }}
                  style={{ paddingHorizontal: spacing.md, minHeight: 40, borderRadius: radii.pill, borderWidth: 2, borderColor: sel ? c.primary : 'transparent', backgroundColor: sel ? c.glow : c.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: sel ? c.link : c.text }}>{formatClockMinutes(q, use24)}</Text>
                </PressableScale>
              );
            })}
          </View>
          <View style={{ alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.xs }}>
            <PressableScale onPress={() => onDone(draft)} haptic accessibilityLabel="Done" style={{ minHeight: 52, borderRadius: radii.pill, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.onPrimary }}>Done</Text>
            </PressableScale>
            <PressableScale onPress={onCancel} accessibilityLabel="Cancel" style={{ minHeight: 52, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.textMuted }}>Cancel</Text>
            </PressableScale>
          </View>
        </View>
      </View>
    </Modal>
  );
}
