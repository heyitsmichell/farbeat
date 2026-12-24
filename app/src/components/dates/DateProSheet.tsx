// "More nights like this": the Farbeat Pro sheet for date nights. Same rules as VisitProSheet.
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { Calendar, History, Pencil, Star } from 'lucide-react-native';
import { useT } from '../../i18n';
import { useOfferings, useProStatus } from '../../lib/pro';
import { TRIAL_DAYS, withTrialEligibility } from '../../lib/proLogic';
import { Button, PressableScale } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';

const ROWS = [
  { label: 'dates.proSheet.every', icon: Star, tint: 'blushTint', ink: 'onBlush' },
  { label: 'dates.proSheet.plan', icon: Calendar, tint: 'skyTint', ink: 'onSky' },
  { label: 'dates.proSheet.own', icon: Pencil, tint: 'butterTint', ink: 'onButter' },
  { label: 'dates.proSheet.past', icon: History, tint: 'lavenderTint', ink: 'onLavender' },
] as const;

export function DateProSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const { status } = useProStatus();
  const { loaded } = useOfferings();
  const annual = withTrialEligibility(loaded.offers, status).annual;
  // Price and trial are promised only when the store itself gave them.
  const offer = annual.live && !!annual.priceString && annual.hasTrial;
  return (
    <Modal visible={visible} transparent animationType={reduce ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end', paddingTop: insets.top + spacing.xl }}>
        <Pressable accessibilityLabel={t('dates.close')} accessibilityRole="button" onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(59,42,47,0.45)' }} />
        <View accessibilityViewIsModal style={{ flexShrink: 1, width: '100%', maxWidth: 640, alignSelf: 'center', backgroundColor: c.bg, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero }}>
          <ScrollView bounces={false} contentContainerStyle={{ paddingHorizontal: 22, paddingTop: spacing.md, paddingBottom: Math.max(insets.bottom, 24), gap: spacing.md }}>
            <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: c.edgeButton }} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.link, textAlign: 'center' }}>{t('dates.proSheet.eyebrow')}</Text>
            <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>{t('dates.proSheet.title')}</Text>
            <View style={{ gap: spacing.sm }}>
              {ROWS.map(({ label, icon: Icon, tint, ink }) => (
                <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 36 }}>
                  <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: c[tint], alignItems: 'center', justifyContent: 'center' }}>
                    <Icon size={20} color={c[ink]} strokeWidth={2.2} />
                  </View>
                  <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{t(label)}</Text>
                </View>
              ))}
            </View>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted, textAlign: 'center' }}>{t('dates.proSheet.staysFree')}</Text>
            <View>
              <Button title={offer ? t('dates.proSheet.trial', { count: TRIAL_DAYS }) : t('dates.proSheet.see')} onPress={() => { onClose(); router.push('/paywall' as never); }} />
              {offer ? <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted, textAlign: 'center', marginTop: spacing.xs }}>{t('dates.proSheet.price', { price: annual.priceString! })}</Text> : null}
            </View>
            <PressableScale onPress={onClose} accessibilityLabel={t('common.notNow')} style={{ minHeight: 44, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>{t('common.notNow')}</Text>
            </PressableScale>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
