// One-tap reply sticker on the partner's sky (hug back, "I'm free too", heart back). Optional, no obligation copy.
import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { HardShadow, PressableScale } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii } from '../theme/tokens';
import type { IconComp } from './icons';

export function QuickReply({ label, sentLabel = 'Sent', icon: Icon, onPress }: { label: string; sentLabel?: string; icon?: IconComp; onPress: () => Promise<void> | void }) {
  const { c } = useTheme();
  const [sent, setSent] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const go = async () => {
    if (sent) return;
    setSent(true);
    timer.current = setTimeout(() => setSent(false), 3500);
    try { await onPress(); } catch { /* outbox retries; stay quiet */ }
  };
  return (
    <HardShadow color="rgba(59,42,47,0.22)" offset={3} radius={radii.chip}>
      <PressableScale haptic onPress={go} disabled={sent} accessibilityLabel={label}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: radii.chip, backgroundColor: c.butter, borderWidth: 2, borderColor: c.edgeSoft }}>
        {Icon ? <Icon size={18} color={c.onButter} strokeWidth={2.4} /> : null}
        <Text maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.bold, fontSize: 14, color: c.onButter }}>{sent ? sentLabel : label}</Text>
      </PressableScale>
    </HardShadow>
  );
}
