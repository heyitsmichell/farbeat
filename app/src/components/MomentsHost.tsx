// Global (root layout) listener for Phase 4b broadcasts: incoming touch banner (plays the pattern) and the cargo toast.
// Separate from Home's heart/hug banner, which lives in SkyHeader.
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOut, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMyCouple } from '../lib/AppProvider';
import { useCargoEarned, useIncomingTouch } from '../lib/moments4bHooks';
import { cargoPhrase } from '../lib/moments4b';
import { CargoIcon } from './CargoIcons';
import { PressableScale } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';

const SHOW_MS = 4500;

function Pill({ children, label, onPress, accent }: { children: React.ReactNode; label: string; onPress: () => void; accent?: string }) {
  const { c } = useTheme();
  const reduce = useReducedMotion();
  return (
    <Animated.View entering={reduce ? undefined : FadeInDown.duration(220)} exiting={reduce ? undefined : FadeOut.duration(160)}>
      <PressableScale onPress={onPress} accessibilityLabel={`${label}. Dismiss`} style={{ minHeight: 44, borderRadius: radii.pill, backgroundColor: accent ?? c.surface, borderWidth: 1.5, borderColor: c.border, paddingHorizontal: 16, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'center', maxWidth: '92%' }}>
        {children}
      </PressableScale>
    </Animated.View>
  );
}

export function MomentsHost() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { data: pair } = useMyCouple();
  const partner = pair?.partner?.display_name ?? 'Your person';
  const { touch, dismiss: dismissTouch } = useIncomingTouch();
  const { earned, dismiss: dismissCargo } = useCargoEarned();

  useEffect(() => { if (!touch) return; const t = setTimeout(dismissTouch, SHOW_MS); return () => clearTimeout(t); }, [touch?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!earned) return; const t = setTimeout(dismissCargo, SHOW_MS); return () => clearTimeout(t); }, [earned?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!touch && !earned) return null;
  const cargoText = earned ? `The plane picked up ${cargoPhrase(earned.kind)}` : '';
  const touchText = touch ? `${partner} sent “${touch.name}”` : '';
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', bottom: insets.bottom + 96, left: 0, right: 0, gap: spacing.sm }}>
      {touch ? (
        <Pill label={touchText} onPress={dismissTouch} accent={c.blushTint}>
          <Text numberOfLines={2} style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{touchText}</Text>
        </Pill>
      ) : null}
      {earned ? (
        <Pill label={cargoText} onPress={dismissCargo} accent={c.skyTint}>
          <CargoIcon kind={earned.kind} size={28} />
          <Text numberOfLines={2} style={{ flexShrink: 1, fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{cargoText}</Text>
        </Pill>
      ) : null}
    </View>
  );
}
