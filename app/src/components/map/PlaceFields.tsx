// The fields a place has, for adding and for editing: been or someday, a month, a few words.
import { useRef } from 'react';
import { Platform, ScrollView, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useT } from '../../i18n';
import type { PlaceKind } from '../../lib/mapLogic';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { Body, Button, H1, Screen } from '../../ui';
import { KeyboardAvoid, scrollToEndWhenKeyboardUp } from '../KeyboardAvoid';
import { BackRow } from '../PlaceholderScreen';
import { Choices, MonthPick } from './Bits';

export const NOTE_MAX = 200;
export interface PlaceDraft { kind: PlaceKind; month: string | null; note: string }

export function PlaceForm({ title, region, above, draft, onChange, fromVisit, partner, busy, error, saveTitle, onSave, below }: {
  title: string; region: string | null; above?: React.ReactNode; draft: PlaceDraft; onChange: (d: PlaceDraft) => void; fromVisit?: boolean; partner: string | null;
  busy: boolean; error: string | null; saveTitle: string; onSave: () => void; below?: React.ReactNode;
}) {
  const t = useT();
  const { c } = useTheme();
  const scroller = useRef<any>(null);
  const stack = useWindowDimensions().fontScale >= 1.8;
  const label = (text: string) => <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{text}</Text>;
  return (
    <Screen>
      <KeyboardAvoid behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.md }}>
          <View>
            <BackRow />
            <H1 style={{ marginBottom: 0 }}>{title}</H1>
            {region ? <Body muted>{region}</Body> : null}
          </View>
          {above}
          {fromVisit ? <Body muted>{t('map.place.fromVisit')}</Body> : (
            <Choices value={draft.kind} stack={stack} onChange={(kind) => onChange({ ...draft, kind })} options={[{ key: 'been', label: t('map.place.been') }, { key: 'someday', label: t('map.place.someday') }]} />
          )}
          {draft.kind === 'been' && !fromVisit ? <View style={{ gap: spacing.sm }}>{label(t('map.place.when'))}<MonthPick month={draft.month} onChange={(month) => onChange({ ...draft, month })} /></View> : null}
          <View style={{ gap: spacing.sm }}>
            {label(t('map.place.note'))}
            <TextInput value={draft.note} onChangeText={(v) => onChange({ ...draft, note: v.slice(0, NOTE_MAX) })} maxLength={NOTE_MAX} multiline editable={!busy} onFocus={scrollToEndWhenKeyboardUp(scroller)}
              accessibilityLabel={t('map.place.note')} placeholder={t('map.place.noteHint')} placeholderTextColor={c.textMuted}
              style={{ minHeight: 96, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.edgeRose, backgroundColor: c.surface, color: c.text, fontFamily: fonts.medium, fontSize: 16, padding: 14, textAlignVertical: 'top' }} />
          </View>
          <Body muted>{partner ? t('map.place.seesName', { name: partner }) : t('map.place.seesThey')}</Body>
          {error ? <Text accessibilityRole="alert" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.warning }}>{error}</Text> : null}
        </ScrollView>
        <Button title={busy ? t('map.saving') : saveTitle} onPress={onSave} disabled={busy} />
        {below}
      </KeyboardAvoid>
    </Screen>
  );
}
