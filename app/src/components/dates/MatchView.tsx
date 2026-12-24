// "You both liked this": shown only after the server says there is a match.
import { ScrollView, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop, Ellipse } from 'react-native-svg';
import { useT } from '../../i18n';
import type { DateKit } from '../../lib/datesApi';
import { Button, IconButton, PressableScale } from '../../ui';
import { CloseIcon } from '../icons';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { Tag, useKitLine } from './KitCards';
import { MochiPair } from './look';

const HEART = 'M0 6 C-10 -1 -7 -8 -3 -7 C-1 -6.5 0 -5 0 -4 C0 -5 1 -6.5 3 -7 C7 -8 10 -1 0 6 Z';
const CONFETTI: [number, number, string][] = [[40, 30, '#C4466A'], [150, 22, '#9B7BE0'], [270, 26, '#C4466A'], [210, 50, '#3FA877'], [90, 68, '#F5C451'], [306, 72, '#4C8FE0'], [34, 130, '#9B7BE0'], [316, 148, '#F5C451']];

function Sky() {
  const { c } = useTheme();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ borderRadius: radii.hero, overflow: 'hidden', borderWidth: 3, borderColor: c.edgeSoft }}>
      <Svg width="100%" height={260} viewBox="0 0 344 260" preserveAspectRatio="xMidYMid slice">
        <Defs><LinearGradient id="match" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={c.sky} /><Stop offset="0.5" stopColor={c.lavender} /><Stop offset="1" stopColor={c.blush} /></LinearGradient></Defs>
        <Rect x={0} y={0} width={344} height={260} fill="url(#match)" />
        {CONFETTI.map(([x, y, color]) => <Rect key={`${x} ${y}`} x={x} y={y} width={9} height={5} rx={1} fill={color} />)}
        <Path d={HEART} fill="#C4466A" transform="translate(115 108)" />
        <Path d={HEART} fill="#C4466A" transform="translate(172 96) scale(1.4)" />
        <Path d={HEART} fill="#C4466A" transform="translate(232 104)" />
        <Ellipse cx={40} cy={248} rx={90} ry={34} fill={c.surface} />
        <Ellipse cx={172} cy={258} rx={150} ry={32} fill={c.surface} />
        <Ellipse cx={305} cy={250} rx={90} ry={30} fill={c.surface} />
      </Svg>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 142, alignItems: 'center' }}><MochiPair size={84} gap={18} /></View>
    </View>
  );
}

export function MatchView({ kit, pro, onClose, onPlan, onSee }: { kit: DateKit; pro: boolean; onClose: () => void; onPlan: () => void; onSee: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const line = useKitLine()(kit);
  const locked = !pro && !kit.playable;
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, padding: spacing.lg, gap: spacing.md }}>
      <View style={{ flexDirection: 'row' }}><IconButton icon={CloseIcon} label={t('dates.close')} onPress={onClose} /></View>
      <Sky />
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 30, color: c.text, textAlign: 'center' }}>{t('dates.bothLiked')}</Text>
      <View accessible style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, backgroundColor: c.surface, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border, padding: spacing.lg }}>
        <View style={{ flexGrow: 1, flexShrink: 1, gap: spacing.xs }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{kit.title}</Text>
          <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{line}</Text>
        </View>
        {kit.is_free ? <Tag kind="free" /> : locked ? <Tag kind="pro" /> : null}
      </View>
      <View>
        {locked ? (
          <>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, textAlign: 'center', marginBottom: spacing.sm }}>{t('dates.onePro')}</Text>
            <Button title={t('dates.seeDate')} onPress={onSee} />
          </>
        ) : (
          <>
            <Button title={t('dates.pickTime')} onPress={onPlan} />
            <Button title={t('dates.seeDate')} variant="ghost" onPress={onSee} />
          </>
        )}
        <PressableScale onPress={onClose} accessibilityLabel={t('dates.keepSwiping')} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.link }}>{t('dates.keepSwiping')}</Text>
        </PressableScale>
      </View>
    </ScrollView>
  );
}
