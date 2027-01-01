// Date Vault swipe deck (placeholder deck UI: Reanimated spring + haptics). Pro gates NEW writes only (ADR-010).
import { useState } from 'react';
import { Text, View } from 'react-native';
import { CalendarHeart } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { useQuery } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { fetchDateCards, fetchMatches, swipe } from '../../src/lib/data';
import { useProStatus } from '../../src/lib/pro';
import { PausedBanner } from '../../src/components/ProBits';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Body, Button, Chip, EmptyState, H1, PressableScale, Screen, Skeleton, Title } from '../../src/ui';
import { Mochi } from '../../src/components/Mochi';
import { HeartIcon } from '../../src/components/icons';
import { vaultTags } from '../../src/lib/vaultTags';
import { DATE_NIGHTS_LIVE } from '../../src/lib/dates';
import { BucketEntry } from '../../src/components/dates/Entries';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, motion, radii, spacing, type } from '../../src/theme/tokens';
import { haptics } from '../../src/theme/haptics';
import { OFFLINE_TEXT, offlineNoData } from '../../src/lib/queryState';
import { useMochiColours } from '../../src/lib/mochiColours';

const THRESHOLD = 110;

export default function Vault() {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const cards = useQuery({ queryKey: ['date-cards', session?.user.id], queryFn: () => fetchDateCards(session?.user.id), enabled: !!session });
  const reduce = useReducedMotion();
  const [idx, setIdx] = useState(0);
  const [matched, setMatched] = useState<string | null>(null);
  const x = useSharedValue(0);
  const crossed = useSharedValue(false);
  const couple = pair?.couple;
  const premium = useProStatus().pro;
  const card = cards.data?.[idx];

  const finish = async (liked: boolean) => {
    if (!couple || !session || !card) return;
    try {
      await swipe(couple.id, session.user.id, card.id, liked);
      // Mutual-match feedback: check matches after swipe (server creates match via trigger).
      if (liked) {
        const m = await fetchMatches(couple.id).catch(() => []);
        if (m.some((r) => r.card_id === card.id)) { haptics.dateMatch(); setMatched(card.title); }
      }
      setIdx((i) => i + 1);
    } catch {
      // Not queued: keep this card so the swipe can be tried again.
    } finally {
      x.value = 0; // the card always snaps back to centre; on success the next card is already showing
    }
  };
  const tick = () => haptics.swipeThreshold();
  const choose = (liked: boolean) => {
    if (reduce) { void finish(liked); return; }
    x.value = withSpring(liked ? 500 : -500, motion.spring, () => runOnJS(finish)(liked));
  };

  const pan = Gesture.Pan()
    .onUpdate((e) => {
      x.value = e.translationX;
      const over = Math.abs(e.translationX) > THRESHOLD;
      if (over && !crossed.value) runOnJS(tick)();
      crossed.value = over;
    })
    .onEnd((e) => {
      if (Math.abs(e.translationX) > THRESHOLD) {
        const liked = e.translationX > 0;
        if (reduce) runOnJS(finish)(liked);
        else x.value = withSpring(liked ? 500 : -500, motion.spring, () => runOnJS(finish)(liked));
      } else x.value = reduce ? 0 : withSpring(0, motion.spring);
      crossed.value = false;
    });
  const style = useAnimatedStyle(() => ({ transform: reduce ? [{ translateX: x.value }] : [{ translateX: x.value }, { rotate: `${x.value / 20}deg` }] }));

  if (!premium) {
    return (
      <Screen>
        <BackRow />
<H1>Date Vault</H1>
        <PausedBanner id="vault" />
        <Body muted>Swiping on new dates is part of Farbeat Pro. Existing matches stay readable.</Body>
        <Button title="See Farbeat Pro" onPress={() => router.push('/paywall')} />
        <Button title="View matches" variant="ghost" onPress={() => router.push('/vault/matches')} />
        {DATE_NIGHTS_LIVE ? <BucketEntry /> : null}
      </Screen>
    );
  }
  const dismissMatch = () => setMatched(null);
  if (matched) {
    return (
      <Screen>
        <BackRow />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
            <Mochi mood="hug" color={mochiThem} wear={themWear} size={120} />
            <View style={{ marginLeft: -16 }}><Mochi mood="hug" color={mochiMe} wear={meWear} size={120} /></View>
          </View>
          <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 32, color: c.text, textAlign: 'center' }}>It’s a match</Text>
          <Body muted style={{ textAlign: 'center' }}>{`You both liked ${matched}. It’s saved in your matches.`}</Body>
          <View style={{ alignSelf: 'stretch' }}>
            <Button title="See your matches" onPress={() => { dismissMatch(); router.push('/vault/matches'); }} />
            <Button title="Keep swiping" variant="ghost" onPress={dismissMatch} />
          </View>
        </View>
      </Screen>
    );
  }
  return (
    <Screen>
      <BackRow />
      <H1>Date Vault</H1>
      {cards.isLoading ? (
        // R15-50: same shape as the loaded card + choice row, and Matches waits below, so nothing jumps when the card arrives
        <View accessibilityRole="progressbar" accessibilityLabel="Loading">
          <Skeleton height={170} style={{ borderRadius: radii.lg }} />
          <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg }}>
            <View style={{ flex: 1 }}><Skeleton height={52} style={{ borderRadius: radii.pill }} /></View>
            <View style={{ flex: 1 }}><Skeleton height={52} style={{ borderRadius: radii.pill }} /></View>
          </View>
        </View>
      )
        : offlineNoData(cards) ? <EmptyState icon={CalendarHeart} text={OFFLINE_TEXT} />
        : cards.isError ? <EmptyState icon={CalendarHeart} text="We couldn’t load date ideas. Check your connection and try again." actionLabel="Try again" onAction={() => void cards.refetch()} />
        : card ? (
          <>
            <GestureDetector gesture={pan}>
              <Animated.View style={[{ backgroundColor: c.surface, borderRadius: radii.lg, padding: spacing.xl, borderWidth: 1, borderColor: c.border, gap: spacing.sm }, style]}>
                <Title style={type.h1}>{card.title}</Title>
                {card.description ? <Body muted>{card.description}</Body> : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm }}>
                  {vaultTags(card).map((t, i) => <Chip key={t} label={t} tint={(['lavender', 'butter', 'mint'] as const)[i]} />)}
                </View>
              </Animated.View>
            </GestureDetector>
            <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg }}>
              <PressableScale containerStyle={{ flex: 1 }} onPress={() => choose(false)} haptic accessibilityLabel="Not for us" style={{ minHeight: 52, borderRadius: radii.pill, borderWidth: 2, borderColor: c.border, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>Not for us</Text>
              </PressableScale>
              <PressableScale containerStyle={{ flex: 1 }} onPress={() => choose(true)} haptic accessibilityLabel="We’d love this" style={{ minHeight: 52, borderRadius: radii.pill, backgroundColor: c.primary, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }}>
                <HeartIcon size={18} color={c.onPrimary} />
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.onPrimary }}>We’d love this</Text>
              </PressableScale>
            </View>
          </>
        ) : <EmptyState icon={CalendarHeart} text="No more date ideas for now. Check your matches, or try again tomorrow." />}{/* R15-41: the Matches button below already covers this; two matches buttons read as a glitch */}
      {cards.isLoading ? null : <Button title="Matches" variant="ghost" onPress={() => router.push('/vault/matches')} />}
      {DATE_NIGHTS_LIVE && !cards.isLoading ? <BucketEntry /> : null}
    </Screen>
  );
}
