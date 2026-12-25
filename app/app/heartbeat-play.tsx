// F2: heartbeat player. Plays the partner's exact rhythm as haptics with a pulsing heart (on open, or live).
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../src/lib/AppProvider';
import { fetchLatestHeartbeat, markHeartbeatPlayed } from '../src/lib/delightApi';
import { HeartPulse } from '../src/components/HeartPulse';
import { BackRow } from '../src/components/PlaceholderScreen';
import { Body, Button, H1, Screen } from '../src/ui';
import { qk } from '../src/sync/realtime';
import { agoLabel } from '../src/lib/time';
import { spacing } from '../src/theme/tokens';
import { playPattern } from '../modules/couple-haptics';
import { OFFLINE_TEXT, offlineNoData } from '../src/lib/queryState';

export default function HeartbeatPlayer() {
  const qc = useQueryClient();
  const { data: pair } = useMyCouple();
  const partnerId = pair?.partner?.id;
  const cid = pair?.couple.id;
  const hb = useQuery({ queryKey: cid ? qk.heartbeat(cid) : ['heartbeat'], queryFn: () => fetchLatestHeartbeat(cid!, partnerId!), enabled: !!cid && !!partnerId });
  const [beat, setBeat] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (fn: () => void, ms: number) => { timers.current.push(setTimeout(fn, ms)); };
  useEffect(() => () => { timers.current.forEach(clearTimeout); timers.current = []; }, []);
  const row = hb.data;

  const play = async () => {
    if (!row) return;
    if (!playPattern(row.pattern)) row.pattern.forEach((e) => later(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}), e.t_ms));
    row.pattern.forEach((e) => later(() => setBeat((b) => b + 1), e.t_ms));
    if (!row.played_at) { await markHeartbeatPlayed(row.id); qc.invalidateQueries({ queryKey: qk.heartbeat(cid!) }); }
  };
  return (
    <Screen>
      <BackRow />
      <H1>{`${pair?.partner?.display_name ?? 'Your person'}’s heartbeat`}</H1>
      <View style={{ marginVertical: spacing.xl }}><HeartPulse beat={beat} /></View>
      {row ? (
        <>
          <Body muted style={{ textAlign: 'center' }}>{`Sent ${agoLabel(row.created_at, new Date())}`}</Body>
          <Button title="Play" onPress={play} />
        </>
      ) : <Body muted style={{ textAlign: 'center' }}>{hb.isLoading ? 'Loading…' : offlineNoData(hb) ? OFFLINE_TEXT : 'No heartbeat yet.'}</Body>}
    </Screen>
  );
}
