import { Pressable, Text, View } from 'react-native';
import { Button, NO_BREAK, softShadow } from '../ui';
import { Mochi } from './Mochi';
import { CloseIcon } from './icons';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing, VIBE_META } from '../theme/tokens';
import { useMochiColours } from '../lib/mochiColours';

const CONFETTI: { top: number; left: `${number}%`; color: string; rot: string; w: number; h: number }[] = [
  { top: 14, left: '8%', color: '#E0577A', rot: '-20deg', w: 12, h: 8 }, { top: 8, left: '48%', color: '#F4A6C0', rot: '15deg', w: 14, h: 8 },
  { top: 22, left: '88%', color: '#FFD89A', rot: '30deg', w: 12, h: 14 }, { top: 40, left: '70%', color: '#9CC4FF', rot: '-30deg', w: 14, h: 8 },
  { top: 44, left: '30%', color: '#C9B2FF', rot: '40deg', w: 12, h: 12 }, { top: 66, left: '4%', color: '#FFD89A', rot: '-10deg', w: 8, h: 14 },
];

export type DateMoment = { kind: 'anniversary' | 'partner-birthday' | 'my-birthday'; title: string; sub: string };

/** A paper card with confetti and the two mochis, for the anniversary and birthdays. Dismissible for the day. */
export function DateMomentCard({ moment, partnerColor, myColor, onNote, onDismiss }: { moment: DateMoment; partnerColor?: string; myColor?: string; onNote?: () => void; onDismiss: () => void }) {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c } = useTheme();
  const showNote = moment.kind !== 'my-birthday' && !!onNote;
  return (
    <View style={{ backgroundColor: c[VIBE_META.ready_to_call.tint], borderRadius: radii.card, borderWidth: 2, borderColor: c.border, padding: spacing.lg, marginBottom: spacing.md, alignItems: 'center', gap: spacing.md, overflow: 'hidden', ...softShadow(c, 0.5) }}>
      {CONFETTI.map((p, i) => <View key={i} pointerEvents="none" style={{ position: 'absolute', top: p.top, left: p.left, width: p.w, height: p.h, borderRadius: 2, backgroundColor: p.color, transform: [{ rotate: p.rot }] }} />)}
      <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.md }}>
        <Mochi mood="happy" color={partnerColor ?? mochiThem} wear={themWear} size={56} still />
        {moment.kind === 'my-birthday' ? null : <Mochi mood="happy" color={myColor ?? mochiMe} wear={meWear} size={56} still />}
      </View>
      {/* Full-width title: in a centred column Android measured the italic display font too narrow and dropped the second word (R11C-01). */}
      <Text accessibilityRole="header" maxFontSizeMultiplier={1.4} {...NO_BREAK} style={{ alignSelf: 'stretch', fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: c.text, textAlign: 'center' }}>{moment.title}</Text>
      <Text maxFontSizeMultiplier={1.5} style={{ alignSelf: 'stretch', fontFamily: fonts.medium, fontSize: 15, color: c.textMuted, textAlign: 'center' }}>{moment.sub}</Text>
      {showNote ? <View style={{ alignSelf: 'stretch' }}><Button title="Send them a note" onPress={onNote!} /></View> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Dismiss for today" onPress={onDismiss} hitSlop={4}
        style={{ position: 'absolute', top: 2, right: 2, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <CloseIcon size={20} color={c.textMuted} />
      </Pressable>
    </View>
  );
}
