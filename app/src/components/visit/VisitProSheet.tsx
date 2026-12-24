// "Plan the little things too": the Farbeat Pro sheet for the visit planner.
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { Briefcase, Calendar, History, Mail } from 'lucide-react-native';
import { useOfferings, useProStatus } from '../../lib/pro';
import { TRIAL_DAYS, withTrialEligibility } from '../../lib/proLogic';
import { Button, PressableScale } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';

const ROWS = [
  { label: 'Day by day plan', icon: Calendar, tint: 'blushTint', ink: 'onBlush' },
  { label: 'Packing lists', icon: Briefcase, tint: 'skyTint', ink: 'onSky' },
  { label: 'Goodbye letters', icon: Mail, tint: 'butterTint', ink: 'onButter' },
  { label: 'Visit history', icon: History, tint: 'lavenderTint', ink: 'onLavender' },
] as const;

export function VisitProSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { c } = useTheme();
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
        <Pressable accessibilityLabel="Close" accessibilityRole="button" onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(59,42,47,0.45)' }} />
        <View accessibilityViewIsModal style={{ flexShrink: 1, width: '100%', maxWidth: 640, alignSelf: 'center', backgroundColor: c.bg, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero }}>
          <ScrollView bounces={false} contentContainerStyle={{ paddingHorizontal: 22, paddingTop: spacing.md, paddingBottom: Math.max(insets.bottom, 24), gap: spacing.md }}>
            <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: c.edgeButton }} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.link, textAlign: 'center' }}>FARBEAT PRO</Text>
            <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>Plan the little things too</Text>
            <View style={{ gap: spacing.sm }}>
              {ROWS.map(({ label, icon: Icon, tint, ink }) => (
                <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 36 }}>
                  <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: c[tint], alignItems: 'center', justifyContent: 'center' }}>
                    <Icon size={20} color={c[ink]} strokeWidth={2.2} />
                  </View>
                  <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{label}</Text>
                </View>
              ))}
            </View>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted, textAlign: 'center' }}>Your countdown, ideas and fund stay free.</Text>
            <View>
              <Button title={offer ? `Try Farbeat Pro free for ${TRIAL_DAYS} days` : 'See Farbeat Pro'} onPress={() => router.push('/paywall' as never)} />
              {offer ? <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted, textAlign: 'center', marginTop: spacing.xs }}>{`Then ${annual.priceString} a year for both of you. One of you pays.`}</Text> : null}
            </View>
            <PressableScale onPress={onClose} accessibilityLabel="Not now" style={{ minHeight: 44, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>Not now</Text>
            </PressableScale>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
