// Three thin bars over my local day: when I'm awake, when they are, and the shared stretch (highlighted).
import { View } from 'react-native';
import { useTheme } from '../theme/useTheme';
import type { CallWindow, Range } from '../lib/callWindow';

function Track({ ranges, color, h }: { ranges: Range[]; color: string; h: number }) {
  const { c } = useTheme();
  return (
    <View style={{ height: h, borderRadius: h / 2, backgroundColor: c.border, overflow: 'hidden' }}>
      {ranges.map((r) => (
        <View key={r.start} style={{ position: 'absolute', top: 0, bottom: 0, left: `${(r.start / 1440) * 100}%`, width: `${((r.end - r.start) / 1440) * 100}%`, backgroundColor: color, borderRadius: h / 2 }} />
      ))}
    </View>
  );
}

export function CallBars({ w, tall }: { w: CallWindow; tall?: boolean }) {
  const { c } = useTheme();
  const h = tall ? 12 : 6;
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ gap: tall ? 8 : 4 }}>
      <Track ranges={w.mine} color={c.fillSky} h={h} />
      <Track ranges={w.theirs} color={c.fillBlush} h={h} />
      <Track ranges={w.shared} color={c.primary} h={h} />
    </View>
  );
}
