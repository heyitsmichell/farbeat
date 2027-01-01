// Small parts of the live date: presence chip, step bar, step list, the two mochis and a text link button.
import { Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { Mochi } from '../../Mochi';
import { PressableScale } from '../../../ui';
import { useT } from '../../../i18n';
import type { Presence } from '../../../lib/dateLive';
import { useTheme } from '../../../theme/useTheme';
import { fonts, radii, spacing } from '../../../theme/tokens';
import { useMochiColours } from '../../../lib/mochiColours';

export function PresenceChip({ presence, name }: { presence: Presence; name: string | null }) {
  const { c } = useTheme();
  const t = useT();
  if (presence === 'unknown') return null;
  const here = presence === 'here';
  const text = presence === 'offline'
    ? t('datesLive.offlineChip')
    : presence === 'here'
    ? (name ? t('datesLive.hereName', { name }) : t('datesLive.hereThey'))
    : presence === 'away'
      ? (name ? t('datesLive.awayName', { name }) : t('datesLive.awayThey'))
      : (name ? t('datesLive.notYetName', { name }) : t('datesLive.notYetThey'));
  const ink = here ? c.onMint : c.onButter;
  return (
    <View accessible accessibilityLiveRegion="polite" accessibilityLabel={text}
      style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: here ? c.mintTint : c.butterTint, borderRadius: radii.chip, paddingHorizontal: 12, paddingVertical: 4, minHeight: 32 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ink }} />
      <Text maxFontSizeMultiplier={1.6} style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 13, color: ink }}>{text}</Text>
    </View>
  );
}

export function StepBar({ step, count }: { step: number; count: number }) {
  const { c } = useTheme();
  const t = useT();
  const label = t('datesLive.stepOf', { step, count });
  return (
    <View accessible accessibilityLabel={label} style={{ gap: spacing.xs }}>
      <Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
        {Array.from({ length: count }, (_, i) => (
          <View key={i} style={{ flex: 1, height: i + 1 === step ? 12 : 8, borderRadius: 6, backgroundColor: i + 1 === step ? c.link : i + 1 < step ? c.primary : c.border }} />
        ))}
      </View>
    </View>
  );
}

export function StepList({ titles, step }: { titles: string[]; step: number }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: spacing.sm }}>
      {titles.map((title, i) => {
        const n = i + 1;
        const now = n === step;
        const done = n < step;
        return (
          <View key={n} accessible accessibilityLabel={`${n}. ${title}`} accessibilityState={{ selected: now, checked: done }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radii.md, borderWidth: 2, borderColor: now ? c.primary : c.border, backgroundColor: now ? c.glow : c.surface }}>
            <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: now ? c.primary : done ? c.mintTint : c.glow }}>
              {done ? <Check size={16} color={c.onMint} strokeWidth={3} />
                : <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 13, color: now ? c.onPrimary : c.link }}>{n}</Text>}
            </View>
            <Text maxFontSizeMultiplier={1.6} style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: now ? c.link : c.text }}>{title}</Text>
          </View>
        );
      })}
    </View>
  );
}

export function Mochis({ partnerAway }: { partnerAway: boolean }) {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', gap: spacing.lg, justifyContent: 'center' }}>
      <View style={{ opacity: partnerAway ? 0.35 : 1 }}><Mochi size={56} color={mochiThem} wear={themWear} still /></View>
      <Mochi size={56} color={mochiMe} wear={meWear} still />
    </View>
  );
}

export function LinkButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityLabel={title} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md }}>
      <Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link, textAlign: 'center' }}>{title}</Text>
    </PressableScale>
  );
}

export function ErrorLine({ text }: { text: string | null }) {
  const { c } = useTheme();
  if (!text) return null;
  return <Text accessibilityRole="alert" accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, textAlign: 'center' }}>{text}</Text>;
}
