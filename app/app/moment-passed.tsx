// Shown when a tapped notification points at something that has expired: a closed call window, a letter already opened.
import { Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Screen } from '../src/ui';
import { Mochi } from '../src/components/Mochi';
import { useMyCouple } from '../src/lib/AppProvider';
import { useUses24h } from '../src/lib/clockFormat';
import { useTheme } from '../src/theme/useTheme';
import { fonts, spacing } from '../src/theme/tokens';

export type PassedKind = 'call' | 'letter' | 'mission' | 'generic';

export function passedCopy(kind: PassedKind, partner: string, timeText: string | null) {
  if (kind === 'letter') return { title: 'That letter is already open', body: `You opened ${partner}’s letter earlier.`, primary: 'Go to Letters', to: '/letters' };
  if (kind === 'call') return { title: 'That moment has passed', body: timeText ? `${partner}’s call window closed at ${timeText}.` : `${partner}’s call window has closed.`, primary: 'Go to Together', to: '/together' };
  if (kind === 'mission') return { title: 'That moment has passed', body: 'That mission has wrapped up for the week. A new one is waiting.', primary: 'Go to Together', to: '/together' };
  return { title: 'That moment has passed', body: 'It has come and gone, but there is always something new waiting.', primary: 'Go to Together', to: '/together' };
}

export default function MomentPassed() {
  const { c } = useTheme();
  const router = useRouter();
  const use24 = useUses24h();
  const { data: pair } = useMyCouple();
  const params = useLocalSearchParams<{ kind?: string; detail?: string }>();
  const kind: PassedKind = params.kind === 'call' || params.kind === 'letter' || params.kind === 'mission' ? params.kind : 'generic';
  const partner = pair?.partner?.display_name ?? 'Your person';
  const when = params.detail ? new Date(params.detail) : null;
  const timeText = when && !Number.isNaN(when.getTime()) ? when.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit', hour12: !use24 }) : params.detail && !when ? params.detail : null;
  const copy = passedCopy(kind, partner, timeText);
  return (
    <Screen>
      <View style={{ alignItems: 'center', marginTop: spacing.xl }}>
        <Mochi mood="sleeping" color="#DCCBFF" size={110} />
      </View>
      <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, lineHeight: 32, color: c.text, textAlign: 'center', marginTop: spacing.lg }}>{copy.title}</Text>
      <Text style={{ fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: c.textMuted, textAlign: 'center', marginTop: spacing.sm }}>{copy.body}</Text>
      <View style={{ marginTop: spacing.lg, gap: spacing.xs }}>
        <Button title={copy.primary} onPress={() => router.replace(copy.to as never)} />
        <Button title="Back to Today" variant="ghost" onPress={() => router.replace('/')} />
      </View>
    </Screen>
  );
}
