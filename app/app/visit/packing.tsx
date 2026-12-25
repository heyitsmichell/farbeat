// Packing for the open visit: a private list and a shared one. Adding is Farbeat Pro; ticking and removing are free.
import { useCallback, useRef, useState } from 'react';
import { ScrollView, Text, View, type ScrollViewInstance } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Body, Button, Card, H1, LoadingSkeleton, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { TwoPane } from '../../src/components/TwoPane';
import { useVisitPanes } from '../../src/lib/useVisitPanes';
import { InlineError } from '../../src/components/InlineError';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { PackList, type Span } from '../../src/components/visit/PackList';
import { Sheet } from '../../src/components/visit/Sheet';
import { VisitProSheet } from '../../src/components/visit/VisitProSheet';
import { friendlyError } from '../../src/lib/errors';
import type { PackKind } from '../../src/lib/packing';
import { useIsLive, useProStatus } from '../../src/lib/pro';
import { removeVisitItem, toggleVisitItem, type VisitData, type VisitItem } from '../../src/lib/visitApi';
import { usePeople, useRefreshVisit, useVisit } from '../../src/lib/visitHooks';
import { qk } from '../../src/sync/realtime';
import { CONTENT_MAX } from '../../src/lib/windowClass';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

export default function VisitPacking() {
  const { c } = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useVisit();
  const two = useVisitPanes();
  const rowY = useRef(0);
  const rightY = useRef(0);
  const { pair, partner, myId } = usePeople();
  const refresh = useRefreshVisit();
  const pro = useProStatus();
  const live = useIsLive();
  const [selected, setSelected] = useState<VisitItem | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState<{ kind: string; message: string } | null>(null);
  const [asked, setAsked] = useState(false); // the Pro sheet, opened by a tap or a PRO_REQUIRED answer
  const [onTop, setOnTop] = useState(true);
  // The sheet is a modal: put it away while the paywall (or anything else) is over this screen.
  useFocusEffect(useCallback(() => { setOnTop(true); return () => { setOnTop(false); setAsked(false); }; }, []));

  const coupleId = pair?.couple.id ?? '';
  const visit = q.data?.visit ?? null;
  const items = q.data?.items ?? [];
  const locked = pro.known && !pro.pro; // unknown status: neither a lock nor a paywall
  const empty = !items.some((i) => i.kind === 'pack' || i.kind === 'shared_pack');
  const gate = locked && !!visit && empty; // nothing to use yet, so the sheet is the page

  const scroller = useRef<ScrollViewInstance>(null);
  const viewHeight = useRef(0);
  const focused = useRef<(() => Span) | null>(null);
  // Scroll so that this ends just above the keyboard (the view has already shrunk by its height).
  const show = (span: Span) => scroller.current?.scrollTo({ y: Math.max(0, span.bottom + spacing.sm - viewHeight.current), animated: true });
  // A frame later, so the new layout is in and the scroll is not clamped to the old length.
  const keepField = () => requestAnimationFrame(() => { if (focused.current) show(focused.current()); });
  const onFieldFocus = (where: (() => Span) | null) => { focused.current = where; if (where) keepField(); };

  const toggle = async (item: VisitItem) => {
    const key = qk.visit(coupleId);
    const setDone = (done: boolean) => qc.setQueryData<VisitData>(key, (d) => d && { ...d, items: d.items.map((i) => (i.id === item.id ? { ...i, done } : i)) });
    setError(null);
    await qc.cancelQueries({ queryKey: key }); // an older fetch must not undo the tick
    setDone(!item.done);
    try { await toggleVisitItem(item.id, !item.done); } catch (e) { setDone(item.done); setError({ kind: item.kind, message: friendlyError(e) }); }
    void refresh();
  };

  const remove = async () => {
    if (!selected) return;
    const { id } = selected;
    setRemovingId(id); setError(null);
    try {
      await removeVisitItem(id);
      await refresh();
    } catch (e) { setError({ kind: selected.kind, message: friendlyError(e) }); void refresh(); } finally {
      // Another item may have been opened or removed meanwhile; leave that one alone.
      setRemovingId((current) => (current === id ? null : current));
      setSelected((current) => (current?.id === id ? null : current));
    }
  };

  const openPro = () => { setAsked(true); void pro.refetch(); };
  const closePro = () => {
    setAsked(false);
    if (gate) { if (router.canGoBack()) router.back(); else router.replace('/'); }
  };

  const list = (kind: PackKind, title: string, placeholder: string, hint?: string) => (
    <PackList key={`${kind}:${visit?.id}`} kind={kind} title={title} hint={hint} placeholder={placeholder}
      items={items} visitId={visit?.id ?? ''} myId={myId} coupleId={coupleId} locked={locked}
      error={error?.kind === kind ? error.message : null}
      onToggle={(i) => { void toggle(i); }} onSelect={setSelected} onProRequired={openPro}
      onFieldFocus={onFieldFocus}
      offset={() => rowY.current + (!two && kind === 'shared_pack' ? rightY.current : 0)} onReveal={(span) => requestAnimationFrame(() => show(span))} />
  );

  const badge = (
            <View accessible accessibilityLabel="Farbeat Pro" style={{ backgroundColor: c.lavenderTint, borderRadius: radii.chip, paddingHorizontal: 9, minHeight: 26, justifyContent: 'center' }}>
              <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.bold, fontSize: 13, color: c.onLavender }}>Pro</Text>
            </View>
  );

  return (
    <Screen wide style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView ref={scroller} onLayout={(e) => { viewHeight.current = e.nativeEvent.layout.height; keepField(); }} onContentSizeChange={keepField}
          style={{ flex: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg, width: '100%', maxWidth: two ? undefined : CONTENT_MAX, alignSelf: 'center' }}>
          {two ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md }}>
              <BackRow />
              <H1 style={{ flex: 1, marginBottom: 0 }}>Packing</H1>
              {badge}
            </View>
          ) : (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <BackRow />
                {badge}
              </View>
              <H1 style={{ marginBottom: spacing.sm }}>Packing</H1>
            </>
          )}
          {q.isError ? <InlineError message={friendlyError(q.error)} onRetry={() => void q.refetch()} busy={q.isFetching} /> : null}
          {!q.data ? (q.isError ? null : <LoadingSkeleton rows={3} />) : !visit ? (
            <Card>
              <Body style={{ textAlign: 'center' }}>Packing lists live with a visit. Plan one and start yours.</Body>
              <Button title="Plan a visit" onPress={() => router.push('/visit/plan' as never)} />
            </Card>
          ) : (
            <>
              <View onLayout={(e) => { rowY.current = e.nativeEvent.layout.y; }}>
                <TwoPane keep showRight={two} onRightY={(y) => { rightY.current = y; }}
                  left={list('pack', 'Just yours', 'Add to your list', 'Only you can see this list')}
                  right={list('shared_pack', 'Don’t forget, both of you', 'Add for both of you')} />
              </View>
              {locked ? <Button title="Add with Farbeat Pro" onPress={openPro} /> : null}
            </>
          )}
        </ScrollView>
      </KeyboardAvoid>
      <Sheet visible={!!selected} title="Item" onClose={() => setSelected(null)}>
        {selected ? (
          <>
            <Body style={{ textAlign: 'center' }}>{selected.body}</Body>
            {selected.kind === 'shared_pack' ? <Body muted style={{ textAlign: 'center' }}>{`Added by ${selected.created_by === myId ? 'you' : partner ?? 'your person'}`}</Body> : null}
            <View>
              <Button title={removingId === selected.id ? 'Removing...' : 'Remove item'} variant="ghost" disabled={removingId === selected.id} onPress={() => { void remove(); }} />
              <Button title="Close" onPress={() => setSelected(null)} />
            </View>
          </>
        ) : null}
      </Sheet>
      <VisitProSheet visible={onTop && !live && !selected && (gate || asked)} onClose={closePro} />
    </Screen>
  );
}
