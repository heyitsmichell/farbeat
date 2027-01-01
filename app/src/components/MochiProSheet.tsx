// "Dress up your Mochis": the Farbeat Pro sheet for the bow, flower and luggage tag (Figma 02 · M 317:2926). Same rules as VisitProSheet.
import { useRef } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Briefcase, Calendar, Mail } from 'lucide-react-native';
import { useT } from '../i18n';
import { useOfferings, useProStatus } from '../lib/pro';
import { TRIAL_DAYS, withTrialEligibility } from '../lib/proLogic';
import { Button, PressableScale } from '../ui';
import { SheetModal } from './SheetModal';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';
import { BowIcon } from './Mochi';

const ROWS = [
  { label: 'settings.mochi.pro.items', icon: null, tint: 'blushTint', ink: 'onBlush' },
  { label: 'settings.mochi.pro.packing', icon: Briefcase, tint: 'skyTint', ink: 'onSky' },
  { label: 'settings.mochi.pro.letters', icon: Mail, tint: 'butterTint', ink: 'onButter' },
  { label: 'settings.mochi.pro.days', icon: Calendar, tint: 'blushTint', ink: 'onBlush' },
] as const;

export function MochiProSheet({ visible, onClose, onSee }: { visible: boolean;
  /** "Not now", the close button or a tap outside: back to what was on. */
  onClose: () => void;
  /** Off to the Pro page: hide this sheet, but keep the item being tried on. */
  onSee: () => void }) {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { status } = useProStatus();
  const { loaded } = useOfferings();
  const annual = withTrialEligibility(loaded.offers, status).annual;
  // Price and trial are promised only when the store itself gave them.
  const offer = !!annual?.hasTrial;
  // The paywall is a modal screen: iOS can only present it once this sheet is gone.
  const toPaywall = useRef(false);
  const onClosed = () => { if (!toPaywall.current) return; toPaywall.current = false; router.push('/paywall' as never); };
  return (
    <SheetModal visible={visible} onClose={onClose} onClosed={onClosed} closeLabel={t('settings.mochi.pro.close')} containerStyle={{ paddingTop: insets.top + spacing.xl }}>
        <View accessibilityViewIsModal style={{ flexShrink: 1, width: '100%', maxWidth: 640, alignSelf: 'center', backgroundColor: c.bg, borderTopLeftRadius: radii.hero, borderTopRightRadius: radii.hero }}>
          <ScrollView bounces={false} contentContainerStyle={{ paddingHorizontal: 22, paddingTop: spacing.md, paddingBottom: Math.max(insets.bottom, 24), gap: spacing.md }}>
            <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: c.edgeButton }} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.link, textAlign: 'center' }}>{t('settings.mochi.pro.eyebrow')}</Text>
            <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 26, color: c.text, textAlign: 'center' }}>{t('settings.mochi.pro.title')}</Text>
            <View style={{ gap: spacing.sm }}>
              {ROWS.map(({ label, icon: Icon, tint, ink }) => (
                <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 36 }}>
                  <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: c[tint], alignItems: 'center', justifyContent: 'center' }}>
                    {Icon ? <Icon size={20} color={c[ink]} strokeWidth={2.2} /> : <BowIcon />}
                  </View>
                  <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{t(label)}</Text>
                </View>
              ))}
            </View>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.textMuted, textAlign: 'center' }}>{t('settings.mochi.pro.staysFree')}</Text>
            <View>
              <Button title={offer ? t('settings.mochi.pro.trial', { count: TRIAL_DAYS }) : t('settings.mochi.pro.see')} onPress={() => { toPaywall.current = true; onSee(); }} />
              {offer ? <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted, textAlign: 'center', marginTop: spacing.xs }}>{t('settings.mochi.pro.price', { price: annual!.priceString })}</Text> : null}
            </View>
            <PressableScale onPress={onClose} accessibilityLabel={t('common.notNow')} style={{ minHeight: 44, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>{t('common.notNow')}</Text>
            </PressableScale>
          </ScrollView>
        </View>
    </SheetModal>
  );
}
