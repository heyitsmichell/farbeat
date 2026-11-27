// Presentational one-tap reaction row (Prompt.dc.html). Not wired yet: render only when reaction data is available.
import { Text, View } from 'react-native';
import { Flame, Heart, HeartHandshake, Laugh, Sparkles, type LucideIcon } from 'lucide-react-native';
import { PressableScale } from '../ui';
import { useTheme } from '../theme/useTheme';
import { fonts, radii } from '../theme/tokens';

export type ReactionId = 'heart' | 'laugh' | 'hug' | 'wow' | 'fire';
export const REACTION_META: { id: ReactionId; label: string; Icon: LucideIcon; tint: 'blushTint' | 'butterTint' | 'lavenderTint' | 'skyTint' | 'glow' }[] = [
  { id: 'heart', label: 'a heart', Icon: Heart, tint: 'blushTint' },
  { id: 'laugh', label: 'a laugh', Icon: Laugh, tint: 'butterTint' },
  { id: 'hug', label: 'a hug', Icon: HeartHandshake, tint: 'lavenderTint' },
  { id: 'wow', label: 'a wow', Icon: Sparkles, tint: 'skyTint' },
  { id: 'fire', label: 'a fire', Icon: Flame, tint: 'glow' },
];

export function ReactionBar({ selected, onSelect, partnerName }: {
  selected?: ReactionId | null; onSelect: (id: ReactionId | null) => void; partnerName?: string;
}) {
  const { c, mode } = useTheme();
  const sel = REACTION_META.find((r) => r.id === selected);
  return (
    <View>
      <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.textMuted, marginBottom: 8 }}>React with one tap</Text>
      <View accessibilityRole="toolbar" accessibilityLabel="Reactions" style={{ flexDirection: 'row', gap: 8 }}>
        {REACTION_META.map(({ id, label, Icon, tint }) => {
          const on = id === selected;
          return (
            <View key={id} style={{ flex: 1 }}>
              <PressableScale haptic onPress={() => onSelect(on ? null : id)} accessibilityLabel={`React with ${label}`} accessibilityState={{ selected: on }}
                style={{ height: 54, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', borderWidth: 3,
                  backgroundColor: on ? c[tint] : c.surface, borderColor: on ? c.primary : mode === 'light' ? '#FFFFFF' : c.border,
                  transform: [{ scale: on ? 1.06 : 1 }] }}>
                <Icon size={26} color={on ? c.link : c.textMuted} strokeWidth={2} />
              </PressableScale>
            </View>
          );
        })}
      </View>
      {sel ? <Text style={{ marginTop: 8, fontFamily: fonts.semibold, fontSize: 13, color: c.success }}>{`Sent ${sel.label}${partnerName ? ` · ${partnerName} will see it on their sky` : ''}`}</Text> : null}
    </View>
  );
}
