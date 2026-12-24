// One past visit as a tilted sticker. A link to its memories when it has some, plain otherwise.
import { Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { PressableScale, StickerTile, TileIcon, TileText } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { visitDates, visitHeading, visitLines, opensMemories, pastelAt, type PastVisit } from '../../lib/visitHistory';

const TILTS = ['-1.2deg', '1deg', '-0.7deg'];
export const tiltAt = (i: number) => ({ transform: [{ rotate: TILTS[i % TILTS.length] }] });

export function PastVisitCard({ visit, index, badge, onPress }: { visit: PastVisit; index: number; badge?: string; onPress: () => void }) {
  const { c } = useTheme();
  const { heading, sub } = visitHeading(visit);
  const dates = visitDates(visit);
  const lines = visitLines(visit);
  const open = opensMemories(visit);
  const label = [heading, sub, dates, ...lines, badge].filter(Boolean).join(', ');
  const place = [{ marginBottom: spacing.xl }, tiltAt(index)];
  const card = (
    <StickerTile pastel={pastelAt(index)} style={[{ padding: spacing.lg }, open ? null : place]}>
      <View accessible={!open} accessibilityLabel={open ? undefined : label} style={{ gap: spacing.xs }}>
        <TileText style={{ fontFamily: fonts.display, fontSize: 24 }}>{heading}</TileText>
        {sub ? <TileText style={{ fontFamily: fonts.medium, fontSize: 14 }}>{sub}</TileText> : null}
        <TileText style={{ fontFamily: fonts.bold, fontSize: 16 }}>{dates}</TileText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: spacing.sm }}>
          <View style={{ flexGrow: 1, flexShrink: 1, gap: spacing.xs }}>
            {lines.map((line, i) => {
              const text = <TileText key={line} style={{ fontFamily: fonts.medium, fontSize: 14, flexShrink: 1 }}>{line}</TileText>;
              // The memories line is always the last one.
              return open && i === lines.length - 1
                ? <View key={line} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>{text}<TileIcon icon={ChevronRight} size={18} /></View>
                : text;
            })}
          </View>
          {badge ? (
            <View style={{ marginLeft: 'auto', backgroundColor: c.surface, borderRadius: radii.chip, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.onLavender }}>{badge}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </StickerTile>
  );
  if (!open) return card;
  return (
    <PressableScale onPress={onPress} haptic accessibilityRole="link" accessibilityLabel={`${label}. See the memories`} containerStyle={place}>
      {card}
    </PressableScale>
  );
}
