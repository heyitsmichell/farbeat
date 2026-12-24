// Link an idea to a bucket list wish or a date night. Removing a link lives on the idea's own sheet.
import { useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { Body, Button, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { KeyboardAvoid } from '../../src/components/KeyboardAvoid';
import { Sheet } from '../../src/components/visit/Sheet';
import { DateProSheet } from '../../src/components/dates/DateProSheet';
import { useKitLine } from '../../src/components/dates/KitCards';
import { QueryNotice } from '../../src/components/dates/Loading';
import { useT } from '../../src/i18n';
import { addWish, linkVisitItem } from '../../src/lib/datesApi';
import { DATE_NIGHTS_LIVE, linksAfter, WISH_MAX } from '../../src/lib/dates';
import { useBucket, useDateNights, useRefreshDates } from '../../src/lib/datesHooks';
import { errorCode, friendlyError } from '../../src/lib/errors';
import { useIsLive } from '../../src/lib/pro';
import { getVisit } from '../../src/lib/visitApi';
import { useRefreshVisit, useVisit } from '../../src/lib/visitHooks';
import { uuidv7 } from '../../src/sync/uuidv7';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii, spacing } from '../../src/theme/tokens';

export default function LinkRoute() {
  return DATE_NIGHTS_LIVE ? <LinkIdea /> : <Redirect href={'/visit/ideas' as never} />;
}

function LinkIdea() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const { item: itemId, kind } = useLocalSearchParams<{ item?: string; kind?: string }>();
  const isWish = kind !== 'date';
  const visitQ = useVisit();
  const bucket = useBucket();
  const nights = useDateNights();
  const kitLine = useKitLine();
  const refresh = useRefreshDates();
  const refreshVisit = useRefreshVisit();
  const live = useIsLive();
  const [chosen, setChosen] = useState<string | null>(null);
  const [newWish, setNewWish] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const flying = useRef(false);
  const draftId = useRef<{ words: string; id: string } | null>(null);

  const idea = visitQ.data?.items.find((i) => i.id === itemId) ?? null;
  const current = (isWish ? idea?.wish_id : idea?.kit_id) ?? null;
  const picked = chosen ?? current;
  const q = isWish ? bucket : nights;
  const options = isWish
    ? (bucket.data?.wishes ?? []).filter((w) => !w.done || w.id === current).map((w) => ({ id: w.id, title: w.title, line: '' }))
    : (nights.data?.kits ?? []).filter((k) => k.works_together).map((k) => ({ id: k.id, title: k.title, line: kitLine(k) }));
  const pro = isWish ? bucket.data?.pro : nights.data?.pro;
  const leave = () => { if (router.canGoBack()) router.back(); else router.replace('/visit/ideas' as never); };

  const run = async (work: () => Promise<void>) => {
    if (flying.current) return;
    flying.current = true; setBusy(true); setError(null);
    try { await work(); } catch (e) {
      if (errorCode(e) === 'PRO_REQUIRED') setAsked(true);
      else setError(errorCode(e) === 'LIMIT_REACHED' ? t('bucket.limit') : friendlyError(e));
      void refresh();
    } finally { flying.current = false; setBusy(false); }
  };
  const link = () => run(async () => {
    if (!idea || !picked) return;
    const links = linksAfter((await getVisit()).items, idea.id, isWish ? 'wish' : 'date', picked);
    if (!links) { setError(t('ideaLinks.gone')); void refreshVisit(); return; }
    await linkVisitItem(idea.id, links.wish, links.kit);
    await Promise.all([refreshVisit(), refresh()]).catch(() => {});
    leave();
  });
  const add = () => {
    const words = newWish?.trim();
    if (!words) return;
    setNewWish(null);
    // Kept until it is saved: after a failure the sheet opens with these words again.
    if (draftId.current?.words !== words) draftId.current = { words, id: uuidv7() };
    void run(async () => {
      if (!draftId.current) return;
      const id = draftId.current.id;
      await addWish(id, words);
      await refresh().catch(() => {});
      draftId.current = null; setChosen(id);
    });
  };

  return (
    <Screen style={{ padding: 0 }}>
      <KeyboardAvoid behavior="padding" style={{ flex: 1 }}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg }}>
          <BackRow />
          <H1 style={{ marginBottom: spacing.xs }}>{t(isWish ? 'ideaLinks.wishTitle' : 'ideaLinks.dateTitle')}</H1>
          {idea ? <Body muted style={{ marginBottom: spacing.md }}>{t('ideaLinks.forIdea', { idea: idea.body })}</Body> : null}
          {visitQ.data && !idea ? <Body muted>{t('ideaLinks.gone')}</Body> : null}
          {!visitQ.data && (visitQ.isError || visitQ.fetchStatus === 'paused') ? <QueryNotice q={visitQ} /> : null}
          {!q.data || q.isError ? <QueryNotice q={q} /> : null}
          {q.data && !options.length ? <Body muted>{t(isWish ? 'ideaLinks.noWishes' : 'ideaLinks.noDates')}</Body> : null}
          <View accessibilityRole="radiogroup">
            {options.map((o) => {
              const on = o.id === picked;
              return (
                <PressableScale key={o.id} onPress={() => setChosen(o.id)} accessibilityRole="radio" accessibilityLabel={[o.title, o.line].filter(Boolean).join(', ')} accessibilityState={{ selected: on, checked: on }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, padding: spacing.md, marginBottom: spacing.sm, borderRadius: radii.card, borderWidth: 2, borderColor: on ? c.primary : c.border, backgroundColor: c.surface }}>
                  <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: on ? c.primary : c.textMuted, alignItems: 'center', justifyContent: 'center' }}>
                    {on ? <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: c.primary }} /> : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{o.title}</Text>
                    {o.line ? <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{o.line}</Text> : null}
                  </View>
                </PressableScale>
              );
            })}
          </View>
          {isWish && bucket.data ? <Button title={t('ideaLinks.newWish')} variant="ghost" onPress={() => (pro === false ? setAsked(true) : setNewWish(draftId.current?.words ?? ''))} /> : null}
        </ScrollView>
        <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
          {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, textAlign: 'center' }}>{error}</Text> : null}
          <Button title={t('ideaLinks.link')} onPress={() => { void link(); }} disabled={busy || !idea || !picked || picked === current} />
        </View>
      </KeyboardAvoid>
      <Sheet visible={newWish !== null} keyboardAware title={t('ideaLinks.newWish')} onClose={() => setNewWish(null)}>
        <TextInput autoFocus value={newWish ?? ''} onChangeText={(v) => setNewWish(v.slice(0, WISH_MAX))} maxLength={WISH_MAX} returnKeyType="done" onSubmitEditing={add}
          placeholder={t('bucket.placeholder')} placeholderTextColor={c.textMuted} accessibilityLabel={t('bucket.placeholder')}
          style={{ fontFamily: fonts.medium, fontSize: 16, color: c.text, borderWidth: 2, borderColor: c.edgeButton, borderRadius: radii.pill, paddingHorizontal: spacing.lg, minHeight: 52 }} />
        <View>
          <Button title={t('ideaLinks.newWishAdd')} onPress={add} disabled={!newWish?.trim()} />
          <Button title={t('dates.own.cancel')} variant="ghost" onPress={() => setNewWish(null)} />
        </View>
      </Sheet>
      <DateProSheet visible={asked && !live && pro === false} onClose={() => setAsked(false)} />
    </Screen>
  );
}
