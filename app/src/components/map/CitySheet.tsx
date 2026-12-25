// The city search in a sheet, for screens that have more on them than a city.
import { Text } from 'react-native';
import type { CityHit } from '../../lib/cities';
import { useT } from '../../i18n';
import { useTheme } from '../../theme/useTheme';
import { fonts } from '../../theme/tokens';
import { Sheet } from '../visit/Sheet';
import { CityPicker, TextButton } from './Bits';

export function CitySheet({ visible, title, error, busy, onPick, onClose, onClear, clearLabel }: { visible: boolean; title: string; error?: string | null; busy?: boolean; onPick: (city: CityHit) => void; onClose: () => void; onClear?: () => void; clearLabel?: string }) {
  const t = useT();
  const { c } = useTheme();
  return (
    <Sheet visible={visible} title={title} onClose={onClose} keyboardAware>
      {error ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>{error}</Text> : null}
      <CityPicker onPick={onPick} disabled={busy} />
      {onClear ? <TextButton title={clearLabel ?? t('map.memory.remove')} onPress={onClear} disabled={busy} /> : null}
      <TextButton title={t('map.close')} onPress={onClose} disabled={busy} />
    </Sheet>
  );
}
