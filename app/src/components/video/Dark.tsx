// Colours of the camera and player pages: dark in every look, because the picture itself can be any colour.
import { Text } from 'react-native';
import { PressableScale } from '../../ui';
import { fonts, radii } from '../../theme/tokens';

export const DARK = { bg: '#1D1417', button: '#3A3134', chip: 'rgba(29,20,23,0.72)', chipSolid: '#2A1E23', text: '#FFFFFF', muted: '#EADFE3', pink: '#FFC9D6', red: '#E0446C', bar: '#FF8FA8', track: '#4A4144', primary: '#C2456A' } as const;

export function DarkButton({ title, onPress, primary }: { title: string; onPress: () => void; primary?: boolean }) {
  return (
    <PressableScale onPress={onPress} accessibilityLabel={title} style={{ minHeight: 52, borderRadius: radii.pill, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: primary ? DARK.primary : DARK.button }}>
      <Text maxFontSizeMultiplier={1.6} style={{ fontFamily: fonts.bold, fontSize: 16, color: DARK.text, textAlign: 'center' }}>{title}</Text>
    </PressableScale>
  );
}
