import { TextInput } from 'react-native';
import { useT } from '../../i18n';
import { NOTE_MAX } from '../../lib/safetyApi';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii } from '../../theme/tokens';

export function NoteField({ value, onChange, placeholder, editable, onFocus }: { value: string; onChange: (v: string) => void; placeholder: string; editable: boolean; onFocus?: () => void }) {
  const { c } = useTheme();
  const t = useT();
  return (
    <TextInput value={value} onChangeText={onChange} maxLength={NOTE_MAX} multiline editable={editable} onFocus={onFocus} placeholder={placeholder} placeholderTextColor={c.textMuted}
      accessibilityLabel={t('safety.report.noteLabel')} textAlignVertical="top" maxFontSizeMultiplier={1.8}
      style={{ minHeight: 96, maxHeight: 180, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.edgeRose, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16, padding: 14 }} />
  );
}
