// Ideas for the open visit: add, tick off, remove.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ScrollView, Text, TextInput, View, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react-native';
import { Body, Button, Card, H1, LoadingSkeleton, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { InlineError } from '../../src/components/InlineError';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { Mochi } from '../../src/components/Mochi';
import { Sheet } from '../../src/components/visit/Sheet';
import { useT } from '../../src/i18n';
import { friendlyError } from '../../src/lib/errors';
import { addVisitItem, removeVisitItem, toggleVisitItem, getVisit, type VisitData, type VisitItem } from '../../src/lib/visitApi';
import { createIdeaQueue, withPending } from '../../src/lib/ideaQueue';
import { usePeople, useRefreshVisit, useVisit } from '../../src/lib/visitHooks';
import { IDEA_MAX, ideasCount, sortIdeas } from '../../src/lib/visitLogic';
import { qk } from '../../src/sync/realtime';
import { uuidv7 } from '../../src/sync/uuidv7';
import { DATE_NIGHTS_LIVE, linksAfter } from '../../src/lib/dates';
import { linkVisitItem } from '../../src/lib/datesApi';
import { useRefreshDates } from '../../src/lib/datesHooks';
import { useIsLive, useProStatus } from '../../src/lib/pro';
import { DateProSheet } from '../../src/components/dates/DateProSheet';
import { IdeaLinkRows, IdeaPills } from '../../src/components/dates/IdeaLinks';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { useMochiColours } from '../../src/lib/mochiColours';

const queue = createIdeaQueue(addVisitItem, uuidv7);

export default function VisitIdeas() {
  const { me: mochiMe, them: mochiThem } = useMochiColours();
  const { c } = useTheme();
  const router = useRouter();
  const t = useT();
  const qc = useQueryClient();
  const q = useVisit();
  const { pair, partner, myId } = usePeople();
  const refresh = useRefreshVisit();
  const [text, setField] = useState('');
  const textRef = useRef(''); // read by submit, so a double press cannot send the same words twice
  const setText = (v: string) => { textRef.current = v; setField(v); };
  const { pending, failed } = useSyncExternalStore(queue.subscribe, queue.getState);
  const [removing, setRemoving] = useState(false);
  const [selected, setSelected] = useState<VisitItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refreshDates = useRefreshDates();
  const pro = useProStatus();
  const live = useIsLive();
  const [asked, setAsked] = useState(false); // the Pro sheet, for linking

  const visit = q.data?.visit ?? null;
  const scroller = useRef<ScrollViewInstance>(null);
  const viewHeight = useRef(0);
  const revealId = useRef<string | null>(null); // my own submit only, never a fetched row
  // Bring the row just submitted above the keyboard; done ideas may sit below it, so not simply the end.
  const reveal = (id: string) => (e: LayoutChangeEvent) => {
    if (id !== revealId.current) return;
    revealId.current = null;
    const { y, height } = e.nativeEvent.layout;
    // A frame later, so the list has grown and the scroll is not clamped to its old length.
    requestAnimationFrame(() => scroller.current?.scrollTo({ y: Math.max(0, y + height + spacing.sm - viewHeight.current), animated: true }));
  };
  const items = sortIdeas(visit ? withPending(q.data?.items ?? [], pending, visit.id, myId) : []);
  const saving = (id: string) => pending.some((p) => p.id === id);
  const lost = failed.filter((f) => f.visitId === visit?.id && f.body !== text.trim());
  // A reply can be lost after the server saved the idea: then there is nothing left to retry.
  useEffect(() => {
    const landed = queue.settle((q.data?.items ?? []).map((i) => i.id));
    if (!landed.length) return;
    setError(null);
    if (landed.some((l) => l.body === textRef.current.trim())) setText('');
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const addedBy = (i: VisitItem) => `Added by ${i.created_by === myId ? 'you' : partner ?? 'your person'}`;

  const toggle = async (item: VisitItem) => {
    const key = qk.visit(pair?.couple.id ?? '');
    const setDone = (done: boolean) => qc.setQueryData<VisitData>(key, (d) => d && { ...d, items: d.items.map((i) => (i.id === item.id ? { ...i, done } : i)) });
    setError(null);
    await qc.cancelQueries({ queryKey: key }); // an older fetch must not undo the tick
    setDone(!item.done);
    try { await toggleVisitItem(item.id, !item.done); } catch (e) { setDone(item.done); setError(friendlyError(e)); }
    void refresh();
    // A tick can tick the linked wish too.
    if (DATE_NIGHTS_LIVE && item.wish_id) void refreshDates();
  };

  // The page only changes once the sheet has gone (QA-P1-179).
  const toLink = useRef<string | null>(null);
  const onSheetClosed = () => { const to = toLink.current; toLink.current = null; if (to) router.push(to as never); };

  const link = (kind: 'wish' | 'date') => {
    const item = selected;
    if (!item) return;
    setSelected(null); // the Pro sheet cannot open over this one
    if (pro.known && !pro.pro) setAsked(true);
    else toLink.current = `/visit/link?item=${item.id}&kind=${kind}`;
  };
  const unlink = async (kind: 'wish' | 'date') => {
    if (!selected || removing) return;
    setRemoving(true); setError(null);
    try {
      const links = linksAfter((await getVisit()).items, selected.id, kind, null);
      if (links) await linkVisitItem(selected.id, links.wish, links.kit);
      else setError(t('ideaLinks.gone'));
      await Promise.all([refresh(), refreshDates()]);
    } catch (e) { setError(friendlyError(e)); void refresh(); } finally { setRemoving(false); setSelected(null); }
  };

  const add = async (words?: string) => {
    const body = (words ?? textRef.current).trim();
    if (!body || !visit) return;
    if (textRef.current.trim() === body) setText('');
    setError(null);
    const key = qk.visit(pair?.couple.id ?? '');
    const saved = queue.add(visit.id, body, async (row) => {
      await qc.cancelQueries({ queryKey: key }); // an older fetch must not drop it again
      qc.setQueryData<VisitData>(key, (d) => (d && d.visit?.id === row.visit_id && !d.items.some((i) => i.id === row.id) ? { ...d, items: [...d.items, row] } : d));
    });
    revealId.current = queue.getState().pending.at(-1)?.id ?? null;
    const result = await saved;
    if (!result.ok) {
      setError(friendlyError(result.error));
      if (!textRef.current.trim()) setText(body);
    }
    void refresh();
  };

  const remove = async () => {
    if (!selected) return;
    setRemoving(true); setError(null);
    try {
      await removeVisitItem(selected.id);
      await refresh();
    } catch (e) { setError(friendlyError(e)); void refresh(); } finally { setRemoving(false); setSelected(null); }
  };

  return (
    <Screen style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView ref={scroller} onLayout={(e) => { viewHeight.current = e.nativeEvent.layout.height; }} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg }}>
          <BackRow />
          <H1 style={{ marginBottom: spacing.xs }}>Ideas</H1>
          {items.length ? <Body muted style={{ marginBottom: spacing.sm }}>{ideasCount(items)}</Body> : null}
          {q.isError && !(q.data && visit && error) ? <InlineError message={friendlyError(q.error)} onRetry={() => void q.refetch()} busy={q.isFetching} /> : null}
          {!q.data ? (q.isError ? null : <LoadingSkeleton rows={3} />) : !visit ? (
            <Card>
              <Body style={{ textAlign: 'center' }}>Ideas live with a visit. Plan one and start the list.</Body>
              <Button title="Plan a visit" onPress={() => router.push('/visit/plan' as never)} />
            </Card>
          ) : !items.length ? (
            <Body muted style={{ textAlign: 'center', marginTop: spacing.xl }}>Nothing here yet. What would you love to do together?</Body>
          ) : items.map((item) => (
            <View key={item.id} onLayout={reveal(item.id)}>
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, marginBottom: spacing.sm }}>
              <PressableScale onPress={() => { void toggle(item); }} disabled={saving(item.id)} haptic accessibilityRole="checkbox" accessibilityLabel={item.body} accessibilityState={{ checked: item.done, disabled: saving(item.id) }}
                style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: item.done ? c.success : c.textMuted, backgroundColor: item.done ? c.mintTint : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                  {item.done ? <Check size={16} color={c.success} strokeWidth={3} /> : null}
                </View>
              </PressableScale>
              <PressableScale onPress={() => { toLink.current = null; setSelected(item); }} disabled={saving(item.id)} accessibilityLabel={`${item.body}. ${addedBy(item)}${item.done ? ', done' : ''}${DATE_NIGHTS_LIVE && item.kit_title ? `, ${item.kit_title}` : ''}${DATE_NIGHTS_LIVE && item.wish_id ? `, ${t('ideaLinks.bucketA11y')}` : ''}. Open`} containerStyle={{ flex: 1 }} style={{ minHeight: 44, justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{item.body}</Text>
                <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{`${addedBy(item)}${item.done ? ' · done' : ''}${saving(item.id) ? ' · saving' : ''}`}</Text>
                {DATE_NIGHTS_LIVE ? <IdeaPills item={item} /> : null}
              </PressableScale>
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Mochi size={34} color={item.created_by === myId ? mochiMe : mochiThem} still />
              </View>
            </Card>
            </View>
          ))}
        </ScrollView>
        {visit ? (
          <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
            {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, marginBottom: spacing.xs }}>{error}</Text> : null}
            {lost.map((f) => (
              <PressableScale key={f.id} onPress={() => { void add(f.body); }} accessibilityLabel={`${f.body} was not added. Try again`} style={{ minHeight: 44, justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text }}>{`“${f.body}” wasn’t added. `}<Text style={{ fontFamily: fonts.bold, color: c.link }}>Try again</Text></Text>
              </PressableScale>
            ))}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <TextInput value={text} onChangeText={(v) => setText(v.slice(0, IDEA_MAX))} maxLength={IDEA_MAX} returnKeyType="done" submitBehavior="submit" onSubmitEditing={() => { void add(); }}
                placeholder="Add an idea" placeholderTextColor={c.textMuted} accessibilityLabel="Add an idea"
                style={{ flex: 1, fontFamily: fonts.medium, fontSize: 16, color: c.text, backgroundColor: c.surface, borderWidth: 2, borderColor: c.edgeButton, borderRadius: radii.pill, paddingHorizontal: spacing.lg, minHeight: 52 }} />
              <Button title="Add" onPress={() => { void add(); }} disabled={!text.trim()} />
            </View>
          </View>
        ) : null}
      </KeyboardAvoid>
      <Sheet visible={!!selected} title={DATE_NIGHTS_LIVE ? selected?.body ?? '' : 'Idea'} onClose={() => setSelected(null)} onClosed={onSheetClosed}>
        {selected ? (
          <>
            {DATE_NIGHTS_LIVE ? null : <Body style={{ textAlign: 'center' }}>{selected.body}</Body>}
            <Body muted style={{ textAlign: 'center' }}>{addedBy(selected)}</Body>
            {DATE_NIGHTS_LIVE ? <IdeaLinkRows item={selected} busy={removing} onLink={link} onUnlink={(k) => { void unlink(k); }} /> : null}
            <View>
              <Button title={removing ? 'Removing...' : 'Remove idea'} variant="ghost" disabled={removing} onPress={() => { void remove(); }} />
              <Button title="Close" onPress={() => setSelected(null)} />
            </View>
          </>
        ) : null}
      </Sheet>
      {DATE_NIGHTS_LIVE ? <DateProSheet visible={asked && !live && !pro.pro} onClose={() => setAsked(false)} /> : null}
    </Screen>
  );
}
