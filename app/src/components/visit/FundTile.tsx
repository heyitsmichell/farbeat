// Shared visit-fund tile used on the visit hub in both date states.
import { Wallet } from 'lucide-react-native';
import { PressableScale, StickerTile, TileIcon, TileText } from '../../ui';
import { fundTileText } from '../../lib/fundLogic';
import type { Fund } from '../../lib/fundApi';
import { fonts, spacing } from '../../theme/tokens';

export function FundTile({ fund, unavailable, onPress }: { fund: Fund | null; unavailable: boolean; onPress: () => void }) {
  const title = 'Fund';
  const status = fundTileText(fund, unavailable);
  return <PressableScale onPress={onPress} haptic accessibilityRole="link" accessibilityLabel={`${title}, ${status}`} containerStyle={{ flex: 1 }}>
    <StickerTile pastel="mint" style={{ minHeight: 100, padding: spacing.md, gap: spacing.xs }}>
      <TileIcon icon={Wallet} size={24} />
      <TileText style={{ fontFamily: fonts.bold, fontSize: 18 }}>{title}</TileText>
      <TileText style={{ fontFamily: fonts.medium, fontSize: 14 }}>{status}</TileText>
    </StickerTile>
  </PressableScale>;
}
