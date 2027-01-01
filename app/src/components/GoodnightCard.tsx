// F4: partner is sleeping -> "Dusk" bedtime card with a sleeping Mochi and a "Tuck in" button; after tucking in, a quiet confirmation.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { MoonIcon as Moon } from './icons';
import { useQueryClient } from '@tanstack/react-query';
import { queueTuckIn } from '../lib/data';
import { PressableScale } from '../ui';
import { Mochi } from './Mochi';
import { fonts, radii, spacing } from '../theme/tokens';
import { qk } from '../sync/realtime';
import { useMochiColours } from '../lib/mochiColours';

// Fixed "Dusk" palette (Night.dc.html): the card is always dark, whatever the app theme.
const DUSK = { bg: '#221A2E', surface: '#33284A', text: '#F7EEF6', muted: '#CDBEDB', gold: '#FFD89A', onGold: '#2A1E14' };

export function GoodnightCard({ coupleId, name, tuckedIn, compact }: { coupleId: string; name: string; tuckedIn: boolean; compact?: boolean }) {
  const { them: mochiThem, themWear } = useMochiColours();
  const qc = useQueryClient();
  const [done, setDone] = useState(false);
  const tucked = tuckedIn || done;
  return (
    <View style={{ backgroundColor: DUSK.surface, borderRadius: radii.lg, padding: spacing.lg, marginBottom: spacing.lg, borderWidth: 1, borderColor: 'rgba(255,216,154,0.18)', gap: spacing.sm }}>
      {compact ? null : <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <Mochi mood="sleeping" color={mochiThem} wear={themWear} size={84} still />
        <View style={{ flex: 1 }}>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 24, color: DUSK.text }}>{`${name} is asleep`}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Moon size={14} color={DUSK.muted} strokeWidth={2} />
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: DUSK.muted }}>Bedtime mode</Text>
          </View>
        </View>
      </View>}
      <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: DUSK.muted }}>
        {tucked ? 'Tucked in. They will see it when they wake up.' : `No buzz tonight. ${name} wakes up to your note.`}
      </Text>
      {!tucked && (
        <PressableScale accessibilityLabel={`Tuck ${name} in`} haptic
          onPress={async () => { setDone(true); await queueTuckIn(); qc.invalidateQueries({ queryKey: qk.tuckIn(coupleId) }); }}
          style={{ minHeight: 52, borderRadius: radii.pill, backgroundColor: DUSK.gold, alignItems: 'center', justifyContent: 'center', shadowColor: DUSK.gold, shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 0 }, elevation: 4 }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: DUSK.onGold }}>{`Tuck ${name} in`}</Text>
        </PressableScale>
      )}
    </View>
  );
}
