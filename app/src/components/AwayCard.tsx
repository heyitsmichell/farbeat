import { Pressable, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { Button, NO_BREAK, softShadow } from '../ui';
import { Mochi } from './Mochi';
import { useTheme } from '../theme/useTheme';
import { fonts, radii, spacing, VIBE_META, type MochiWear } from '../theme/tokens';
import type { AwayRow } from '../lib/digest';

const DOTS = ['#FBC9D5', '#FFD89A', '#DCCBFF', '#CFE6FF'];

/** "While you were away": what my partner sent while the app was closed. Each row opens the right screen. */
export function AwayCard({ name, rows, mochiColor, mochiWear, onOpen, onLater }: { name: string; rows: AwayRow[]; mochiColor?: string; mochiWear?: MochiWear | null; onOpen: (r: AwayRow) => void; onLater: () => void }) {
  const { c } = useTheme();
  if (!rows.length) return null;
  return (
    <View style={{ backgroundColor: c[VIBE_META.ready_to_call.tint], borderRadius: radii.card, borderWidth: 2, borderColor: c.border, padding: spacing.md, marginBottom: spacing.md, gap: spacing.sm, ...softShadow(c, 0.5) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Mochi mood="happy" color={mochiColor} wear={mochiWear} size={44} still />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={1.5} {...NO_BREAK} style={{ fontFamily: fonts.display, fontSize: 22, color: c.text }}>While you were away</Text>
          <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{`${name} sent you a few things.`}</Text>
        </View>
      </View>
      {rows.map((r, i) => (
        <Pressable key={r.key} accessibilityRole="link" accessibilityLabel={r.label} onPress={() => onOpen(r)}
          style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: c.surface, borderRadius: radii.md, paddingHorizontal: spacing.md }}>
          <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: DOTS[i % DOTS.length] }} />
          <Text maxFontSizeMultiplier={1.5} style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{r.label}</Text>
          <ChevronRight size={20} color={c.textMuted} />
        </Pressable>
      ))}
      <Button title="Catch up" onPress={() => onOpen(rows[0])} />
      <Button title="Later" variant="ghost" onPress={onLater} />
    </View>
  );
}
