// Pinning ideas to a day: the sheet of ideas without one, and the sheet for an idea that has one.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { longDay, shortDay } from '../../lib/visitDays';
import type { VisitItem } from '../../lib/visitApi';
import { Body, Button, PressableScale } from '../../ui';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { Mochi } from '../Mochi';
import { Sheet } from './Sheet';
import { useMochiColours } from '../../lib/mochiColours';

const PAGE = 7;

/** The Mochi of whoever added the idea; colours from useMochiColours(). */
export const mochiColor = (item: VisitItem, myId: string, colours: { me: string; them: string }) => (item.created_by === myId ? colours.me : colours.them);
export const addedBy = (item: VisitItem, myId: string, partner: string | null) => `Added by ${item.created_by === myId ? 'you' : partner ?? 'your person'}`;

type ListProps = { ideas: VisitItem[]; emptyText: string; myId: string; partner: string | null; onPin: (item: VisitItem) => void; onIdeas: () => void };

/** Ideas with no day yet, each with "Pin". */
export function UnpinnedList({ ideas, emptyText, myId, partner, onPin, onIdeas }: ListProps) {
  const mochiColours = useMochiColours();
  const { c } = useTheme();
  if (!ideas.length) {
    return (
      <View>
        <Body muted style={{ textAlign: 'center' }}>{emptyText}</Body>
        <PressableScale onPress={onIdeas} accessibilityRole="link" accessibilityLabel="Go to Ideas" style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>Go to Ideas</Text>
        </PressableScale>
      </View>
    );
  }
  return (
    <View style={{ gap: spacing.sm }}>
      {ideas.map((item) => (
        <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radii.md, borderWidth: 1.5, borderColor: c.edgeButton, backgroundColor: c.surface }}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Mochi size={34} color={mochiColor(item, myId, mochiColours)} still />
          </View>
          <View accessible style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{item.body}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{addedBy(item, myId, partner)}</Text>
          </View>
          <PressableScale onPress={() => onPin(item)} haptic accessibilityLabel={`Pin ${item.body}`} style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.link }}>Pin</Text>
          </PressableScale>
        </View>
      ))}
    </View>
  );
}

export function PinIdeaSheet({ visible, day, onClose, onClosed, ...list }: ListProps & { visible: boolean; day: string; onClose: () => void; onClosed?: () => void }) {
  return (
    <Sheet visible={visible} title="Pin an idea" onClose={onClose} onClosed={onClosed}>
      <Body muted style={{ textAlign: 'center' }}>{`For ${longDay(day)}`}</Body>
      <UnpinnedList {...list} />
      <Button title="Close" variant="ghost" onPress={onClose} />
    </Sheet>
  );
}

type PinnedProps = {
  item: VisitItem | null; days: string[];
  onMove: (day: string) => void; onUnpin: () => void; onClose: () => void;
  /** Says whether the day list may open (moving needs Pro). */
  canMove: () => boolean;
};

function DayChoices({ current, days, onMove, onBack }: { current: string; days: string[]; onMove: (day: string) => void; onBack: () => void }) {
  // A week at a time, starting near the day it is on: a visit can be a year long.
  const [from, setFrom] = useState(() => Math.max(0, Math.floor(days.indexOf(current) / PAGE) * PAGE));
  const others = days.slice(from, from + PAGE).filter((d) => d !== current);
  return (
    <View>
      {from > 0 ? <Button title="Earlier days" variant="ghost" onPress={() => setFrom(Math.max(0, from - PAGE))} /> : null}
      {others.map((d) => <Button key={d} title={shortDay(d)} variant="ghost" onPress={() => onMove(d)} />)}
      {from + PAGE < days.length ? <Button title="Later days" variant="ghost" onPress={() => setFrom(from + PAGE)} /> : null}
      <Button title="Back" onPress={onBack} />
    </View>
  );
}

function PinnedChoices({ item, days, onMove, onUnpin, onClose, canMove }: PinnedProps & { item: VisitItem }) {
  const [moving, setMoving] = useState(false);
  if (moving) return <DayChoices current={item.day ?? ''} days={days} onMove={onMove} onBack={() => setMoving(false)} />;
  return (
    <View>
      <Button title="Move to another day" variant="ghost" onPress={() => { if (canMove()) setMoving(true); }} />
      <Button title="Unpin" variant="ghost" onPress={onUnpin} />
      <Button title="Close" onPress={onClose} />
    </View>
  );
}

export function PinnedIdeaSheet(props: PinnedProps) {
  const { item, onClose } = props;
  return (
    <Sheet visible={!!item} title="Pinned idea" onClose={onClose}>
      {item ? (
        <>
          <Body style={{ textAlign: 'center' }}>{item.body}</Body>
          <PinnedChoices key={item.id} {...props} item={item} />
        </>
      ) : null}
    </Sheet>
  );
}
