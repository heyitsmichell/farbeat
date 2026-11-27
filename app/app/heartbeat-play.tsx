// F2: heartbeat player. Plays the partner's exact rhythm as haptics with a pulsing heart (on open, or live).
import { useState } from 'react';
import { View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { fetchLatestHeartbeat, markHeartbeatPlayed } from '../src/lib/delightApi';
import { HeartPulse } from '../src/components/HeartPulse';
import { Body, Button, H1, Screen } from '../src/ui';
import { qk } from '../src/sync/realtime';
import { spacing } from '../src/theme/tokens';
import { playPattern } from '../modules/couple-haptics';

export default function HeartbeatPlayer() {
  const qc = useQueryClient();
  const { data: pair } = useMyCouple();
  const partnerId = pair?.partner?.id;
  const cid = pair?.couple.id;
  const hb = useQuery({ queryKey: cid ? qk.heartbeat(cid) : ['heartbeat'], queryFn: () => fetchLatestHeartbeat(cid!, partnerId!), enabled: !!cid && !!partnerId });
  const [beat, setBeat] = useState(0);
  const row = hb.data;

  const play = async () => {
    if (!row) return;
    if (!playPattern(row.pattern)) row.pattern.forEach((e) => setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}), e.t_ms));
    row.pattern.forEach((e) => setTimeout(() => setBeat((b) => b + 1), e.t_ms));
    if (!row.played_at) { await markHeartbeatPlayed(row.id); qc.invalidateQueries({ queryKey: qk.heartbeat(cid!) }); }
  };
  return (
    <Screen>
      <H1>{`${pair?.partner?.display_name ?? 'Your person'}'s heartbeat`}</H1>
      <View style={{ marginVertical: spacing.xl }}><HeartPulse beat={beat} /></View>
      {row ? (
        <>
          <Body muted style={{ textAlign: 'center' }}>{`Sent ${new Date(row.created_at).toLocaleString()}`}</Body>
          <Button title="Play" onPress={play} />
        </>
      ) : <Body muted style={{ textAlign: 'center' }}>{hb.isLoading ? 'Loading...' : 'No heartbeat yet.'}</Body>}
    </Screen>
  );
}
