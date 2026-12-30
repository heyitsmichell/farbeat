// Our bucket list. Adding is Pro; ticking and removing are not.
import { useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react-native';
import { Body, Button, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { Mochi } from '../../src/components/Mochi';
import { Sheet } from '../../src/components/visit/Sheet';
import { DateProSheet } from '../../src/components/dates/DateProSheet';
import { Tag } from '../../src/components/dates/KitCards';
import { QueryNotice } from '../../src/components/dates/Loading';
import { MochiPair } from '../../src/components/dates/look';
import { useT } from '../../src/i18n';
import { addWish, bucketToVisit, linkVisitItem, removeWish, setWishDone, type Bucket, type Wish } from '../../src/lib/datesApi';
import { DATE_NIGHTS_LIVE, takeOff, WISH_MAX, wishCounts } from '../../src/lib/dates';
import { bucketKey, useBucket, useRefreshDates } from '../../src/lib/datesHooks';
import { errorCode, friendlyError } from '../../src/lib/errors';
import { useIsLive } from '../../src/lib/pro';
import { removeVisitItem } from '../../src/lib/visitApi';
import { usePeople, useRefreshVisit, useVisit } from '../../src/lib/visitHooks';
import { uuidv7 } from '../../src/sync/uuidv7';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';
import { useMochiColours } from '../../src/lib/mochiColours';

export default function BucketRoute() {
  return DATE_NIGHTS_LIVE ? <BucketList /> : <Redirect href={'/vault' as never} />;
}

function BucketList() {
  const { me: mochiMe, them: mochiThem } = useMochiColours();
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useBucket();
  const visitQ = useVisit();
  const { pair, partner } = usePeople();
  const refresh = useRefreshDates();
  const refreshVisit = useRefreshVisit();
  const live = useIsLive();
  const [text, setText] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const flying = useRef(new Set<string>());
  const draftId = useRef<{ words: string; id: string } | null>(null); // same words, same wish
  const visitItemId = useRef<Record<string, string>>({});

  const wishes = q.data?.wishes ?? [];
  const pro = q.data?.pro;
  const wish = wishes.find((w) => w.id === selected) ?? null;
  const visit = visitQ.data?.visit ?? null;
  const by = (w: Wish) => (w.by_me ? t('bucket.addedYou') : partner ? t('bucket.addedName', { name: partner }) : t('bucket.addedThey'));
  const say = (e: unknown) => {
    if (errorCode(e) === 'PRO_REQUIRED') setAsked(true);
    else setError(errorCode(e) === 'LIMIT_REACHED' ? t('bucket.limit') : friendlyError(e));
  };

  /** One write at a time per key: a double press does nothing. */
  const once = async (key: string, work: () => Promise<void>) => {
    if (flying.current.has(key)) return;
    flying.current.add(key); setBusy(true); setError(null);
    try { await work(); } catch (e) { say(e); } finally {
      flying.current.delete(key); setBusy(flying.current.size > 0);
      void refresh();
    }
  };

  const toggle = (w: Wish) => once(w.id, async () => {
    const key = bucketKey(pair?.couple.id ?? '');
    const put = (done: boolean) => qc.setQueryData<Bucket>(key, (d) => d && { ...d, wishes: d.wishes.map((x) => (x.id === w.id ? { ...x, done } : x)) });
    await qc.cancelQueries({ queryKey: key });
    put(!w.done);
    try { await setWishDone(w.id, !w.done); } catch (e) { put(w.done); throw e; }
    void refreshVisit();
  });

  const add = () => {
    const words = text.trim();
    if (!words) return;
    if (pro === false) { setAsked(true); return; }
    void once('add', async () => {
      if (draftId.current?.words !== words) draftId.current = { words, id: uuidv7() };
      await addWish(draftId.current.id, words);
      draftId.current = null;
      setText((now) => (now.trim() === words ? '' : now)); // they may have started the next one
    });
  };

  // The page only changes once the sheet has gone (QA-P1-179).
  const toPlan = useRef(false);
  const onSheetClosed = () => { if (!toPlan.current) return; toPlan.current = false; router.push('/visit/plan' as never); };

  // The sheet closes first: a second sheet cannot open over it.
  const onVisit = (w: Wish) => {
    setSelected(null);
    if (!w.on_visit && !visit) { toPlan.current = true; return; }
    if (!w.on_visit && pro === false) { setAsked(true); return; }
    void once(w.id, async () => {
      if (w.on_visit) {
        for (const item of takeOff(visitQ.data?.items ?? [], w)) await (item.remove ? removeVisitItem(item.id) : linkVisitItem(item.id, null, item.kitId));
      } else {
        visitItemId.current[w.id] ??= uuidv7();
        await bucketToVisit(visitItemId.current[w.id], w.id);
        delete visitItemId.current[w.id];
      }
      await refreshVisit();
    });
  };

  const n = wishCounts(wishes);
  return (
    <Screen style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, padding: spacing.lg }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <BackRow />
            {pro === false ? <Tag kind="pro" /> : null}
          </View>
          <H1 style={{ marginBottom: spacing.xs }}>{t('bucket.title')}</H1>
          {n.total ? <Body muted style={{ marginBottom: spacing.sm }}>{`${t('bucket.wishes', { count: n.total })}, ${t('bucket.done', { count: n.done })}`}</Body> : null}
          {!q.data || q.isError ? <QueryNotice q={q} /> : null}
          {q.data && !wishes.length ? (
            <View style={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingVertical: spacing.xl }}>
              <MochiPair size={88} gap={20} />
              <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 28, color: c.text, textAlign: 'center' }}>{t('bucket.emptyTitle')}</Text>
              <Body muted style={{ textAlign: 'center' }}>{t('bucket.emptyBody')}</Body>
            </View>
          ) : wishes.map((w) => (
            <View key={w.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: c.surface, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border, padding: spacing.sm, marginBottom: spacing.sm }}>
              <PressableScale onPress={() => { void toggle(w); }} haptic accessibilityRole="checkbox" accessibilityLabel={w.title} accessibilityState={{ checked: w.done }}
                style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: w.done ? c.success : c.textMuted, backgroundColor: w.done ? c.mintTint : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                  {w.done ? <Check size={16} color={c.success} strokeWidth={3} /> : null}
                </View>
              </PressableScale>
              <PressableScale onPress={() => { toPlan.current = false; setSelected(w.id); }} accessibilityLabel={[t('bucket.open', { title: w.title }), by(w), w.on_visit ? t('bucket.nextVisit') : '', w.done ? t('bucket.doneMark') : ''].filter(Boolean).join(', ')}
                containerStyle={{ flex: 1 }} style={{ minHeight: 44, justifyContent: 'center', gap: spacing.xs }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{w.title}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}>
                  <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{`${by(w)}${w.done ? ` · ${t('bucket.doneMark')}` : ''}`}</Text>
                  {w.on_visit ? (
                    <View style={{ backgroundColor: c.mintTint, borderRadius: radii.pill, paddingHorizontal: spacing.sm, minHeight: 22, justifyContent: 'center' }}>
                      <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: c.onMint }}>{t('bucket.nextVisit')}</Text>
                    </View>
                  ) : null}
                </View>
              </PressableScale>
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Mochi size={34} color={w.by_me ? mochiMe : mochiThem} still /></View>
            </View>
          ))}
        </ScrollView>
        <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
          {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, marginBottom: spacing.xs }}>{error}</Text> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <TextInput value={text} onChangeText={(v) => setText(v.slice(0, WISH_MAX))} maxLength={WISH_MAX} returnKeyType="done" submitBehavior="submit" onSubmitEditing={add}
              placeholder={t('bucket.placeholder')} placeholderTextColor={c.textMuted} accessibilityLabel={t('bucket.placeholder')}
              style={{ flex: 1, fontFamily: fonts.medium, fontSize: 16, color: c.text, backgroundColor: c.surface, borderWidth: 2, borderColor: c.edgeButton, borderRadius: radii.pill, paddingHorizontal: spacing.lg, minHeight: 52 }} />
            <Button title={t('bucket.add')} onPress={add} disabled={!text.trim() || busy} />
          </View>
        </View>
      </KeyboardAvoid>
      <Sheet visible={!!wish} title={wish?.title ?? ''} onClose={() => setSelected(null)} onClosed={onSheetClosed}>
        {wish ? (
          <>
            <Body muted style={{ textAlign: 'center' }}>{by(wish)}</Body>
            <View>
              {/* Until the visit has loaded we cannot say which of the three this is. */}
              {visitQ.data ? <Button title={t(wish.on_visit ? 'bucket.takeOff' : visit ? 'bucket.addToVisit' : 'bucket.planVisit')} onPress={() => onVisit(wish)} disabled={busy} /> : null}
              <Button title={t('bucket.remove')} variant="ghost" disabled={busy} onPress={() => { setSelected(null); void once(wish.id, async () => { await removeWish(wish.id); void refreshVisit(); }); }} />
              <Button title={t('bucket.close')} variant="ghost" onPress={() => setSelected(null)} />
            </View>
          </>
        ) : null}
      </Sheet>
      <DateProSheet visible={asked && !live && pro === false} onClose={() => setAsked(false)} />
    </Screen>
  );
}
