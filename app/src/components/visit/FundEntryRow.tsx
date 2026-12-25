// Shared recent/all fund entry row.
import { Text, View } from 'react-native';
import { PressableScale } from '../../ui';
import { Mochi } from '../Mochi';
import { fundEntryLine, canUndoFundEntry } from '../../lib/fundLogic';
import type { FundEntry } from '../../lib/fundApi';
import { useTheme } from '../../theme/useTheme';
import { fonts, spacing, MOCHI_ME, MOCHI_THEM } from '../../theme/tokens';

export function FundEntryRow({ entry, myId, partner, currency, hidden, newestOwnId, onUndo, disabled }: {
  entry: FundEntry; myId: string; partner: string; currency: string; hidden: boolean; newestOwnId: string | undefined; onUndo: (id: string) => void; disabled?: boolean;
}) {
  const { c } = useTheme();
  const own = entry.user_id === myId;
  const showUndo = own && entry.id === newestOwnId && canUndoFundEntry(entry);
  return <View style={{ minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm }}>
    <Mochi size={36} color={own ? MOCHI_ME : MOCHI_THEM} />
    <View style={{ flex: 1 }}>
      <Text style={{ fontFamily: fonts.bold, color: c.text, fontSize: 14 }}>{fundEntryLine(entry, myId, partner, currency, hidden)}</Text>
      {entry.note ? <Text style={{ fontFamily: fonts.hand, color: c.textMuted, fontSize: 18 }}>{entry.note}</Text> : null}
    </View>
    {showUndo ? <PressableScale onPress={() => onUndo(entry.id)} disabled={disabled} accessibilityRole="button" accessibilityLabel="Undo your latest entry" style={{ minWidth: 52, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.link, fontFamily: fonts.bold }}>Undo</Text></PressableScale> : null}
  </View>;
}
