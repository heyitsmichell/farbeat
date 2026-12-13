// Small Farbeat Pro UI pieces: the "Pro" chip, the gentle paused banner, and the trial chip on Today.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useProStatus } from '../lib/pro';
import { trialLabel } from '../lib/proLogic';
import { PressableScale } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';

/** Tiny "Pro" marker beside a Pro-only action (lavender tint, readable ink). */
export function ProChip({ label = 'PRO' }: { label?: string } = {}) {
  const { c } = useTheme();
  const { pro } = useProStatus();
  if (pro) return null;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ backgroundColor: c.lavenderTint, borderRadius: radii.pill, paddingHorizontal: 8, minHeight: 22, justifyContent: 'center' }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.5, color: c.onLavender }}>{label}</Text>
    </View>
  );
}

const dismissed = new Set<string>();

/** Shown on Pro screens when Pro is off but content exists. Dismissible for the session; never hides anything. */
export function PausedBanner({ id, hasContent = true }: { id: string; hasContent?: boolean }) {
  const { c } = useTheme();
  const router = useRouter();
  const { pro, known } = useProStatus();
  const [, force] = useState(0);
  if (!known || pro || !hasContent || dismissed.has(id)) return null;
  return (
    <View accessibilityRole="summary" style={{ backgroundColor: c.lavenderTint, borderRadius: radii.card, padding: spacing.md, marginBottom: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>Farbeat Pro is resting</Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.text, marginTop: 2 }}>Everything here is still yours. New Pro things wait until it is back.</Text>
        <PressableScale onPress={() => router.push('/paywall' as never)} accessibilityRole="link" accessibilityLabel="See Farbeat Pro" style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link }}>See Farbeat Pro</Text>
        </PressableScale>
      </View>
      <PressableScale onPress={() => { dismissed.add(id); force((n) => n + 1); }} accessibilityLabel="Dismiss" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 20, color: c.text }}>×</Text>
      </PressableScale>
    </View>
  );
}

/** "Farbeat Pro trial · ends Fri" while a trial runs. Opens Farbeat Pro settings. */
export function TrialChip() {
  const { c } = useTheme();
  const router = useRouter();
  const { status } = useProStatus();
  const label = trialLabel(status);
  if (!label) return null;
  return (
    <PressableScale onPress={() => router.push('/settings/pro' as never)} accessibilityRole="link" accessibilityLabel={`${label}. Open Farbeat Pro settings`}
      containerStyle={{ alignSelf: 'flex-start', marginBottom: 8 }} style={{ minHeight: 44, borderRadius: radii.pill, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: c.lavenderTint }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.onLavender }}>{label}</Text>
    </PressableScale>
  );
}
