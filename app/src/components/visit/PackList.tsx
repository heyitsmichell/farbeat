// One packing card: its rows, its add field, and the words that did not get through.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Text, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Lock } from 'lucide-react-native';
import { Card, PressableScale } from '../../ui';
import { isProRequired } from '../../lib/errors';
import { packError, packQueue, sortPack, withPendingPack, type PackKind } from '../../lib/packing';
import type { VisitData, VisitItem } from '../../lib/visitApi';
import { useRefreshVisit } from '../../lib/visitHooks';
import { IDEA_MAX } from '../../lib/visitLogic';
import { qk } from '../../sync/realtime';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';

/** Top and bottom of something, in the scroll content's coordinates. */
export type Span = { top: number; bottom: number };

type Props = {
  kind: PackKind; title: string; hint?: string; placeholder: string;
  items: VisitItem[]; visitId: string; myId: string; coupleId: string;
  /** No add field (not Pro). Ticking and opening stay free. */
  locked: boolean;
  /** A failed tick or remove on this list. */
  error: string | null;
  onToggle: (item: VisitItem) => void;
  onSelect: (item: VisitItem) => void;
  onProRequired: () => void;
  /** The field took or lost focus; while focused, `where` says where it is now. */
  onFieldFocus: (where: (() => Span) | null) => void;
  /** A row I added while the field was not focused (a retry) is now laid out. */
  onReveal: (span: Span) => void;
  /** Where this list's parent starts in the scroll content. */
  offset: () => number;
};

export function PackList({ kind, title, hint, placeholder, items, visitId, myId, coupleId, locked, error, onToggle, onSelect, onProRequired, onFieldFocus, onReveal, offset }: Props) {
  const { c } = useTheme();
  const qc = useQueryClient();
  const refresh = useRefreshVisit();
  const queue = packQueue(kind, myId);
  const { pending, failed } = useSyncExternalStore(queue.subscribe, queue.getState);
  const [text, setField] = useState('');
  const textRef = useRef(''); // read by submit, so a double press cannot send the same words twice
  const setText = (v: string) => { textRef.current = v; setField(v); };
  const [addError, setAddError] = useState<string | null>(null);

  const cardY = useRef(0);
  const field = useRef({ y: 0, height: 0 });
  const focused = useRef(false);
  const revealId = useRef<string | null>(null);
  const fieldSpan = (): Span => ({ top: offset() + cardY.current + field.current.y, bottom: offset() + cardY.current + field.current.y + field.current.height });
  const reveal = (id: string) => (e: LayoutChangeEvent) => {
    if (id !== revealId.current) return;
    revealId.current = null;
    const { y, height } = e.nativeEvent.layout;
    onReveal({ top: offset() + cardY.current + y, bottom: offset() + cardY.current + y + height });
  };

  const rows = sortPack(withPendingPack(items, pending, kind, visitId, myId), kind, myId);
  const saving = (id: string) => pending.some((p) => p.id === id);
  const lost = failed.filter((f) => f.visitId === visitId && f.body !== text.trim());

  // A reply can be lost after the server saved the row: then there is nothing left to retry.
  useEffect(() => {
    const landed = queue.settle(items.map((i) => i.id));
    if (!landed.length) return;
    setAddError(null);
    if (landed.some((l) => l.body === textRef.current.trim())) setText('');
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (words?: string) => {
    const body = (words ?? textRef.current).trim();
    if (!body) return;
    if (locked) { onProRequired(); return; }
    if (textRef.current.trim() === body) setText('');
    setAddError(null);
    const key = qk.visit(coupleId);
    const saved = queue.add(visitId, body, async (row) => {
      await qc.cancelQueries({ queryKey: key }); // an older fetch must not drop it again
      qc.setQueryData<VisitData>(key, (d) => (d && d.visit?.id === row.visit_id && !d.items.some((i) => i.id === row.id) ? { ...d, items: [...d.items, row] } : d));
    });
    // While typing, the screen keeps the field in view and the new row sits just above it.
    revealId.current = focused.current ? null : queue.getState().pending.at(-1)?.id ?? null;
    const result = await saved;
    if (!result.ok) {
      setAddError(packError(result.error));
      if (!textRef.current.trim()) setText(body);
      if (isProRequired(result.error)) onProRequired();
    }
    void refresh();
  };

  const message = addError ?? error;
  return (
    <View onLayout={(e) => { cardY.current = e.nativeEvent.layout.y; }}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          {kind === 'pack' ? <Lock size={18} color={c.text} strokeWidth={2.4} /> : null}
          <Text accessibilityRole="header" style={{ flex: 1, fontFamily: fonts.bold, fontSize: 17, color: c.text }}>{title}</Text>
        </View>
        {hint ? <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted, marginTop: 2 }}>{hint}</Text> : null}
        <View style={{ height: spacing.sm }} />
        {rows.map((item) => (
          <View key={item.id} onLayout={reveal(item.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: -10 }}>
            <PressableScale onPress={() => onToggle(item)} disabled={saving(item.id)} haptic accessibilityRole="checkbox" accessibilityLabel={item.body} accessibilityState={{ checked: item.done, disabled: saving(item.id) }}
              style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: item.done ? c.success : c.textMuted, backgroundColor: item.done ? c.mintTint : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {item.done ? <Check size={14} color={c.success} strokeWidth={3} /> : null}
              </View>
            </PressableScale>
            <PressableScale onPress={() => onSelect(item)} disabled={saving(item.id)} accessibilityLabel={`${item.body}${item.done ? ', done' : ''}${saving(item.id) ? ', saving' : ''}. Open`} containerStyle={{ flex: 1 }} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: item.done ? c.textMuted : c.text }}>{item.body}</Text>
              {saving(item.id) ? <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>saving</Text> : null}
            </PressableScale>
          </View>
        ))}
        {message ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, marginTop: spacing.xs }}>{message}</Text> : null}
        {lost.map((f) => (
          <PressableScale key={f.id} onPress={() => { void add(f.body); }} accessibilityLabel={`${f.body} was not added. Try again`} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text }}>{`“${f.body}” wasn’t added. `}<Text style={{ fontFamily: fonts.bold, color: c.link }}>Try again</Text></Text>
          </PressableScale>
        ))}
        {locked ? null : (
          <View onLayout={(e) => { field.current = e.nativeEvent.layout; }} style={{ marginTop: spacing.sm }}>
            <TextInput value={text} onChangeText={(v) => setText(v.slice(0, IDEA_MAX))} maxLength={IDEA_MAX} returnKeyType="done" submitBehavior="submit" onSubmitEditing={() => { void add(); }}
              onFocus={() => { focused.current = true; onFieldFocus(fieldSpan); }} onBlur={() => { focused.current = false; onFieldFocus(null); }}
              placeholder={placeholder} placeholderTextColor={c.textMuted} accessibilityLabel={placeholder}
              style={{ fontFamily: fonts.medium, fontSize: 16, color: c.text, backgroundColor: c.surface, borderWidth: 2, borderColor: c.edgeButton, borderRadius: radii.pill, paddingHorizontal: spacing.lg, minHeight: 44 }} />
          </View>
        )}
      </Card>
    </View>
  );
}
