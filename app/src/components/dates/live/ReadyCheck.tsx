// Step 0: both say they are ready, or one of them starts anyway.
import { ScrollView, Text, View } from 'react-native';
import { Check, Clock, Phone } from 'lucide-react-native';
import { Button, H1, IconButton } from '../../../ui';
import { BackIcon } from '../../icons';
import { useT } from '../../../i18n';
import type { Presence } from '../../../lib/dateLive';
import { useTheme } from '../../../theme/useTheme';
import { fonts, radii, spacing } from '../../../theme/tokens';
import { ErrorLine, LinkButton, PresenceChip } from './Bits';

export function ReadyCheck({ title, name, presence, meReady, partnerReady, error, onReady, onBegin, onBack }: {
  title: string; name: string | null; presence: Presence; meReady: boolean; partnerReady: boolean; error: string | null;
  onReady: () => void; onBegin: () => void; onBack: () => void;
}) {
  const { c } = useTheme();
  const t = useT();
  const row = (who: string, ready: boolean) => {
    const state = t(ready ? 'datesLive.ready' : 'datesLive.gettingReady');
    const Icon = ready ? Check : Clock;
    return (
      <View accessible accessibilityLabel={`${who}: ${state}`} style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, minHeight: 32 }}>
        <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: ready ? c.mintTint : c.glow }}>
          <Icon size={15} color={ready ? c.onMint : c.textMuted} strokeWidth={2.6} />
        </View>
        <Text maxFontSizeMultiplier={1.8} style={{ flexGrow: 1, fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{who}</Text>
        <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.semibold, fontSize: 13, color: ready ? c.onMint : c.textMuted }}>{state}</Text>
      </View>
    );
  };
  return (
    <View style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.md }}>
        <View style={{ flexDirection: 'row' }}><IconButton icon={BackIcon} label={t('datesLive.back')} onPress={onBack} /></View>
        <H1 style={{ marginBottom: 0 }}>{title}</H1>
        <View style={{ flexDirection: 'row' }}><PresenceChip presence={presence} name={name} /></View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: c.butterTint, borderRadius: radii.card, padding: spacing.lg }}>
          <Phone size={24} color={c.onButter} />
          <View style={{ flex: 1 }}>
            <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.bold, fontSize: 17, color: c.onButter }}>{t('datesLive.callTitle')}</Text>
            <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.medium, fontSize: 14, color: c.onButter }}>{t('datesLive.callBody')}</Text>
          </View>
        </View>
        <View style={{ backgroundColor: c.surface, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border, padding: spacing.lg, gap: spacing.sm }}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{t('datesLive.together')}</Text>
          {row(t('datesLive.you'), meReady)}
          {row(name ?? t('datesLive.them'), partnerReady)}
        </View>
        <Text maxFontSizeMultiplier={1.8} style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{t('datesLive.bothReady')}</Text>
      </ScrollView>
      <ErrorLine text={error} />
      <Button title={!meReady ? t('datesLive.imReady') : name ? t('datesLive.waitingName', { name }) : t('datesLive.waitingThey')} onPress={onReady} disabled={meReady} />
      <LinkButton title={t('datesLive.startAnyway')} onPress={onBegin} />
    </View>
  );
}
