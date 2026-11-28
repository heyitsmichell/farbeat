// Butter "You're offline" banner for Today: connectivity from NetInfo, queued hearts from the outbox.
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { getOutbox } from '../sync/outboxClient';
import { offlineBody, waitingLine } from '../lib/offline';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing } from '../theme/tokens';
import { WifiOffIcon } from './OfflineIcon';

export function useOffline(): boolean {
  const [off, setOff] = useState(false);
  useEffect(() => NetInfo.addEventListener((s) => setOff(s.isConnected === false || s.isInternetReachable === false)), []);
  return off;
}

export function OfflineBanner({ partnerName, skyAt }: { partnerName: string; skyAt: Date | null }) {
  const { c, mode } = useTheme();
  const off = useOffline();
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    if (!off) return;
    let alive = true;
    const read = () => { getOutbox().then((o) => o.pendingCount()).then((n) => { if (alive) setWaiting(n); }).catch(() => {}); };
    read();
    const id = setInterval(read, 3000);
    return () => { alive = false; clearInterval(id); };
  }, [off]);
  if (!off) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ backgroundColor: c.butterTint, borderRadius: radii.card, padding: spacing.lg, gap: 4, borderWidth: 1.5, borderColor: c.edgeRose, marginBottom: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <WifiOffIcon color={c.text} />
        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>You&apos;re offline</Text>
      </View>
      <Text style={{ fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: c.text }}>{offlineBody(partnerName, skyAt)}</Text>
      {waiting > 0 ? <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{waitingLine(waiting)}</Text> : null}
    </View>
  );
}
