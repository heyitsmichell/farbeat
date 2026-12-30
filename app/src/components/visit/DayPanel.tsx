// One day of a visit: its tag and pinned ideas, plus the goodbye day tile and the sheet for its note.
import { Text, TextInput, View } from 'react-native';
import { Check, ChevronRight, Mail, Pin } from 'lucide-react-native';
import { DAY_NOTE_MAX, longDay, shortDay, type DayKind } from '../../lib/visitDays';
import type { VisitItem } from '../../lib/visitApi';
import { Body, Button, Card, PressableScale, StickerTile, TileText } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { Mochi } from '../Mochi';
import { addedBy, mochiColor } from './PinIdeaSheet';
import { Sheet } from './Sheet';
import { useMochiColours } from '../../lib/mochiColours';

const TAGS: { kind: DayKind; label: string }[] = [{ kind: 'ordinary', label: 'Ordinary' }, { kind: 'special', label: 'Special' }];

export function ErrorLine({ message }: { message: string | null }) {
  const { c } = useTheme();
  if (!message) return null;
  return <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, marginTop: spacing.xs }}>{message}</Text>;
}

type Props = {
  day: string; kind: string | null; ideas: VisitItem[]; myId: string; partner: string | null; error: string | null;
  onTag: (kind: DayKind | null) => void; onOpen: (item: VisitItem) => void; onPin: () => void;
  /** Shown under the day on wide windows. */
  children?: React.ReactNode;
};

export function DayPanel({ day, kind, ideas, myId, partner, error, onTag, onOpen, onPin, children }: Props) {
  const mochiColours = useMochiColours();
  const { c } = useTheme();
  return (
    <Card>
      <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 24, color: c.text, marginBottom: spacing.md }}>{shortDay(day)}</Text>
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md }}>
        {TAGS.map((t) => {
          const on = kind === t.kind;
          return (
            <PressableScale key={t.kind} onPress={() => onTag(on ? null : t.kind)} haptic accessibilityRole="radio" accessibilityLabel={t.label} accessibilityState={{ checked: on }}
              containerStyle={{ flexGrow: 1, flexBasis: 120 }}
              style={{ minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.pill, borderWidth: 2, borderColor: on ? c.primary : c.edgeButton, backgroundColor: on ? c.blushTint : c.surface, alignItems: 'center', justifyContent: 'center' }}>
              <Text maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.bold, fontSize: 14, color: on ? c.link : c.text }}>{t.label}</Text>
            </PressableScale>
          );
        })}
      </View>
      {ideas.map((item) => (
        <PressableScale key={item.id} onPress={() => onOpen(item)} accessibilityLabel={`${item.body}. ${addedBy(item, myId, partner)}${item.done ? ', done' : ''}. Open`}
          containerStyle={{ marginBottom: spacing.sm }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radii.chip, backgroundColor: item.created_by === myId ? c.butterTint : c.blushTint }}>
          {item.done ? <Check size={18} color={c.success} strokeWidth={3} /> : <Pin size={18} color={c.text} strokeWidth={2.2} />}
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: item.done ? c.textMuted : c.text, textDecorationLine: item.done ? 'line-through' : 'none' }}>{item.body}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{`${addedBy(item, myId, partner)}${item.done ? ' · done' : ''}`}</Text>
          </View>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Mochi size={34} color={mochiColor(item, myId, mochiColours)} still />
          </View>
        </PressableScale>
      ))}
      {!ideas.length ? <Body muted style={{ textAlign: 'center', marginBottom: spacing.sm }}>Nothing planned. That’s allowed.</Body> : null}
      <ErrorLine message={error} />
      <Button title="Pin an idea" variant="ghost" onPress={onPin} />
      {children}
    </Card>
  );
}

type TileProps = {
  day: string; note: string | null; onPress: () => void;
  /** My own letter for this visit is sealed. */
  sealed: boolean; onLetter: () => void;
  showLetter: boolean;
};

export function GoodbyeTile({ day, note, onPress, sealed, onLetter, showLetter }: TileProps) {
  const { c } = useTheme();
  const words = note ?? 'What would make the last day gentle?';
  const label = sealed ? 'Letter sealed' : 'Write a letter for after';
  return (
    <StickerTile pastel="lavender" style={{ padding: spacing.md, gap: spacing.sm, marginBottom: spacing.md }}>
      {/* Two buttons side by side: the note, and the letter. */}
      <PressableScale onPress={onPress} accessibilityLabel={`${longDay(day)}, goodbye day. ${words}`} accessibilityHint="Edit the note" style={{ gap: spacing.sm, minHeight: 44 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md }}>
          <TileText style={{ fontFamily: fonts.bold, fontSize: 15 }}>{shortDay(day)}</TileText>
          <View style={{ backgroundColor: c.surface, borderRadius: radii.chip, paddingHorizontal: 9, minHeight: 26, justifyContent: 'center' }}>
            <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.bold, fontSize: 13, color: c.onLavender }}>Goodbye day</Text>
          </View>
        </View>
        <TileText style={{ fontFamily: fonts.hand, fontSize: 22 }}>{words}</TileText>
      </PressableScale>
      {showLetter ? <PressableScale onPress={onLetter} accessibilityLabel={label}
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radii.pill, backgroundColor: c.surface }}>
        {sealed ? <Check size={18} color={c.success} strokeWidth={3} /> : <Mail size={18} color={c.text} strokeWidth={2.2} />}
        <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{label}</Text>
        <ChevronRight size={18} color={c.text} strokeWidth={2.2} />
      </PressableScale> : null}
    </StickerTile>
  );
}

type NoteProps = {
  visible: boolean; text: string; busy: boolean; error: string | null; partner: string | null;
  /** Set when the note changed while I was writing; holds the new words. */
  theirs: { note: string | null } | null;
  onChange: (text: string) => void; onSave: () => void; onCancel: () => void; onKeepTheirs: () => void;
};

export function NoteSheet({ visible, text, busy, error, partner, theirs, onChange, onSave, onCancel, onKeepTheirs }: NoteProps) {
  const { c } = useTheme();
  const nearLimit = text.length >= DAY_NOTE_MAX - 30;
  return (
    <Sheet visible={visible} title="Goodbye day" onClose={onCancel} keyboardAware>
      <TextInput value={text} onChangeText={(v) => onChange(v.slice(0, DAY_NOTE_MAX))} maxLength={DAY_NOTE_MAX} multiline editable={!busy}
        placeholder="What would make the last day gentle?" placeholderTextColor={c.textMuted} accessibilityLabel="Note for the goodbye day"
        style={{ fontFamily: fonts.medium, fontSize: 16, color: c.text, backgroundColor: c.surface, borderWidth: 2, borderColor: c.edgeButton, borderRadius: radii.md, padding: spacing.md, minHeight: 100, textAlignVertical: 'top' }} />
      {nearLimit ? <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, textAlign: 'right' }}>{`${text.length} of ${DAY_NOTE_MAX}`}</Text> : null}
      <ErrorLine message={error} />
      {theirs ? (
        <View accessibilityLiveRegion="polite">
          <Body style={{ textAlign: 'center' }}>{`${partner ?? 'Your person'} changed this note while you were writing.`}</Body>
          <Text style={{ fontFamily: fonts.hand, fontSize: 22, color: c.text, textAlign: 'center' }}>{theirs.note ?? 'They cleared it.'}</Text>
          <Button title="Use mine" disabled={busy} onPress={onSave} />
          <Button title="Keep theirs" variant="ghost" disabled={busy} onPress={onKeepTheirs} />
        </View>
      ) : (
        <View>
          <Button title={busy ? 'Saving...' : 'Save'} disabled={busy} onPress={onSave} />
          <Button title="Cancel" variant="ghost" disabled={busy} onPress={onCancel} />
        </View>
      )}
    </Sheet>
  );
}
