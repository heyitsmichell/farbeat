// Swipe through the dates I have not answered. A like stays private until it is a match.
import { useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Body, Button, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { MatchView } from '../../src/components/dates/MatchView';
import { QueryNotice } from '../../src/components/dates/Loading';
import { MochiPair } from '../../src/components/dates/look';
import { SwipeDeck } from '../../src/components/dates/SwipeCard';
import { useT } from '../../src/i18n';
import { canPlan, skippedDeck, swipeDeck } from '../../src/lib/dates';
import { useDateNights, useLike } from '../../src/lib/datesHooks';
import { DateProSheet } from '../../src/components/dates/DateProSheet';
import { useIsLive } from '../../src/lib/pro';
import { usePeople } from '../../src/lib/visitHooks';
import { useTheme } from '../../src/theme/useTheme';
import { haptics } from '../../src/theme/haptics';
import { fonts, spacing } from '../../src/theme/tokens';

export default function DateSwipe() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const q = useDateNights();
  const { partner } = usePeople();
  const { like, busy, error } = useLike();
  const live = useIsLive();
  const [asked, setAsked] = useState(false);
  const [matched, setMatched] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<Set<string> | null>(null); // a second round over the ones I said no to
  // Answered and not yet saved: off the deck at once, so the next card can be answered while this one saves.
  const [sending, setSending] = useState<ReadonlySet<string>>(new Set());
  const flying = useRef(new Set<string>());

  const data = q.data;
  const deck = (data ? (skipped ? skippedDeck(data.kits, skipped) : swipeDeck(data.kits)) : []).filter((k) => !sending.has(k.id));
  const card = deck[0];
  const match = data?.kits.find((k) => k.id === matched) ?? null;

  const choose = async (liked: boolean) => {
    if (!card || flying.current.has(card.id)) return;
    const id = card.id;
    flying.current.add(id); setSending(new Set(flying.current));
    if (skipped) setSkipped((s) => s && new Set(s).add(id));
    const res = await like(id, liked);
    flying.current.delete(id); setSending(new Set(flying.current));
    if (!res) { setSkipped((s) => { if (!s) return s; const back = new Set(s); back.delete(id); return back; }); return; }
    if (liked && res.matched) { haptics.dateMatch(); setMatched(id); }
  };
  const back = () => { if (router.canGoBack()) router.back(); else router.replace('/dates' as never); };

  if (data && match) {
    return (
      <Screen style={{ padding: 0 }}>
        <MatchView kit={match} pro={data.pro} onClose={() => setMatched(null)}
          onSee={() => { setMatched(null); router.push(`/dates/${match.id}` as never); }}
          // Planning a second date without Pro opens the Pro sheet.
          onPlan={() => {
            if (!canPlan(data, match)) { setAsked(true); return; }
            setMatched(null); router.push(`/dates/plan?kit=${match.id}` as never);
          }} />
        <DateProSheet visible={asked && !live && !data.pro} onClose={() => setAsked(false)} />
      </Screen>
    );
  }

  const done = !!data && !card && !busy && !sending.size;
  const header = (
    <>
        <BackRow />
        <H1 style={{ marginBottom: spacing.xs }}>{t('dates.swipeTitle')}</H1>
        {done ? null : <Body muted style={{ marginBottom: spacing.lg }}>{partner ? t('dates.swipeNoteName', { name: partner }) : t('dates.swipeNoteThey')}</Body>}
        {!data || q.isError ? <QueryNotice q={q} /> : null}
        {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, marginBottom: spacing.sm }}>{error}</Text> : null}
    </>
  );
  if (data && card) {
    return (
      <Screen style={{ padding: 0 }}>
        <SwipeDeck header={header} kit={card} next={deck[1]} onChoose={(liked) => { void choose(liked); }} />
        <DateProSheet visible={asked && !live && !data.pro} onClose={() => setAsked(false)} />
      </Screen>
    );
  }
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, padding: spacing.lg }}>
        {header}
        {done ? (
          <>
            <View style={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingVertical: spacing.xl }}>
              <MochiPair size={88} gap={20} />
              <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 28, color: c.text, textAlign: 'center' }}>{t('dates.allTitle')}</Text>
              <Body muted style={{ textAlign: 'center' }}>{t('dates.allBody')}</Body>
            </View>
            <Button title={t('dates.backToDates')} onPress={back} />
            {skippedDeck(data.kits).length ? (
              <PressableScale onPress={() => setSkipped(new Set())} accessibilityLabel={t('dates.goSkipped')} style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.link, textAlign: 'center' }}>{t('dates.goSkipped')}</Text>
              </PressableScale>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
