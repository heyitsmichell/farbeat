// "Pro moment" sheet: shown when a Pro action is tapped or the server answers PRO_REQUIRED. Names exactly what is behind it. Never during a live moment.
import { useCallback, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useProStatus, isLiveMoment, useOfferings, type ProView } from '../lib/pro';
import { FEATURE_COPY, TRIAL_DAYS, withTrialEligibility, canUse, type FeatureKey, type GateCtx } from '../lib/proLogic';
import { isProRequired } from '../lib/errors';
import { Button, Card } from '../ui';
import { SheetModal } from './SheetModal';
import { Mochi } from './Mochi';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';

export function ProMomentSheet({ feature, onClose }: { feature: FeatureKey | null; onClose: () => void }) {
  const { c } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { partnerName, status } = useProStatus();
  const { loaded } = useOfferings();
  // The paywall is a modal screen: iOS can only present it once this sheet is gone.
  const toPaywall = useRef(false);
  const onClosed = () => { if (!toPaywall.current) return; toPaywall.current = false; router.push('/paywall' as never); };
  const copy = feature ? FEATURE_COPY[feature] : null;
  const annual = withTrialEligibility(loaded.offers, status).annual;
  // Price and trial are promised only when the store itself gave them.
  const price = annual?.priceString;
  const go = () => { toPaywall.current = true; onClose(); };
  return (
    <SheetModal visible={!!feature} onClose={onClose} onClosed={onClosed} closeLabel="Close" scrimColor="rgba(40,24,30,0.45)">
      {copy ? (
        <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', backgroundColor: c.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: spacing.lg, paddingBottom: Math.max(insets.bottom, spacing.xl), gap: spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Mochi mood="happy" size={44} still />
            <Text accessibilityRole="header" style={{ fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1, color: c.link }}>FARBEAT PRO</Text>
          </View>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 24, lineHeight: 30, color: c.text }}>{copy.title(partnerName)}</Text>
          <Card quiet style={{ marginBottom: 0, gap: spacing.xs, backgroundColor: c.lavenderTint }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{copy.lead}</Text>
            {copy.bullets.map((b) => <Text key={b} style={{ fontFamily: fonts.medium, fontSize: 14, color: c.text }}>{`· ${b}`}</Text>)}
          </Card>
          <Button title={annual?.hasTrial ? `Try Farbeat Pro free for ${TRIAL_DAYS} days` : 'See Farbeat Pro'} onPress={go} />
          {price ? (
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, textAlign: 'center' }}>
              {annual?.hasTrial ? `Then ${price} a year for both of you. One of you pays.` : `${price} a year for both of you. One of you pays.`}
            </Text>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Not now" onPress={onClose} style={{ minHeight: 44, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>Not now</Text>
          </Pressable>
        </View>
      ) : null}
    </SheetModal>
  );
}

export type ProGate = ProView & {
  /** True when the action may go ahead; otherwise opens the sheet and returns false. */
  check: (feature: FeatureKey, ctx?: GateCtx) => boolean;
  /** Open the sheet for a feature (no-op during a live moment). */
  show: (feature: FeatureKey) => void;
  /** Call from catch blocks: opens the sheet and returns true when the error was PRO_REQUIRED. */
  handleError: (e: unknown) => boolean;
  /** Render once in the screen. */
  sheet: React.ReactNode;
};

export function useProGate(): ProGate {
  const view = useProStatus();
  const [feature, setFeature] = useState<FeatureKey | null>(null);
  const { status, refetch } = view;
  const show = useCallback((f: FeatureKey) => { if (!isLiveMoment()) setFeature(f); }, []);
  const check = useCallback((f: FeatureKey, ctx?: GateCtx) => { if (canUse(f, status, ctx)) return true; show(f); return false; }, [status, show]);
  const handleError = useCallback((e: unknown) => {
    const f = isProRequired(e);
    if (!f) return false;
    show(f); void refetch();
    return true;
  }, [show, refetch]);
  return { ...view, check, show, handleError, sheet: <ProMomentSheet feature={feature} onClose={() => setFeature(null)} /> };
}
