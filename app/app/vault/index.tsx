// Date Vault swipe deck (placeholder deck UI: Reanimated spring + haptics). Pro gates NEW writes only (ADR-010).
import { useState } from 'react';
import { View } from 'react-native';
import { CalendarHeart } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useQuery } from '@tanstack/react-query';
import { useAuth, useMyCouple } from '../../src/lib/AppProvider';
import { fetchDateCards, fetchMatches, swipe } from '../../src/lib/data';
import { useProStatus } from '../../src/lib/pro';
import { PausedBanner } from '../../src/components/ProBits';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { Body, Button, EmptyState, H1, Screen, Title } from '../../src/ui';
import { useTheme } from '../../src/theme/useTheme';
import { motion, radii, spacing, type } from '../../src/theme/tokens';
import { haptics } from '../../src/theme/haptics';

const THRESHOLD = 110;

export default function Vault() {
  const { c } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const { data: pair } = useMyCouple();
  const cards = useQuery({ queryKey: ['date-cards'], queryFn: fetchDateCards });
  const [idx, setIdx] = useState(0);
  const x = useSharedValue(0);
  const crossed = useSharedValue(false);
  const couple = pair?.couple;
  const premium = useProStatus().pro;
  const card = cards.data?.[idx];

  const finish = async (liked: boolean) => {
    if (!couple || !session || !card) return;
    await swipe(couple.id, session.user.id, card.id, liked);
    // Mutual-match feedback: check matches after swipe (server creates match via trigger).
    if (liked) {
      const m = await fetchMatches(couple.id).catch(() => []);
      if (m.some((r) => r.card_id === card.id)) haptics.dateMatch();
    }
    setIdx((i) => i + 1);
    x.value = 0;
  };
  const tick = () => haptics.swipeThreshold();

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
        x.value = withSpring(liked ? 500 : -500, motion.spring, () => runOnJS(finish)(liked));
      } else x.value = withSpring(0, motion.spring);
      crossed.value = false;
    });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { rotate: `${x.value / 20}deg` }] }));

  if (!premium) {
    return (
      <Screen>
        <BackRow />
<H1>Date Vault</H1>
        <PausedBanner id="vault" />
        <Body muted>Swiping on new dates is part of Farbeat Pro. Existing matches stay readable.</Body>
        <Button title="See Farbeat Pro" onPress={() => router.push('/paywall')} />
        <Button title="View matches" variant="ghost" onPress={() => router.push('/vault/matches')} />
      </Screen>
    );
  }
  return (
    <Screen>
      <BackRow />
<H1>Date Vault</H1>
      {card ? (
        <GestureDetector gesture={pan}>
          <Animated.View style={[{ backgroundColor: c.surface, borderRadius: radii.lg, padding: spacing.xl, minHeight: 280, borderWidth: 1, borderColor: c.border }, style]}>
            <Title style={type.h1}>{card.title}</Title>
            <Body muted>{card.description}</Body>
            <View style={{ marginTop: 'auto' }}><Body muted>{`${card.mode} · budget ${card.budget} · ${card.energy}`}</Body></View>
          </Animated.View>
        </GestureDetector>
      ) : <EmptyState icon={CalendarHeart} text="No more date ideas for now. Check your matches, or try again tomorrow." actionLabel="View matches" onAction={() => router.push('/vault/matches')} />}
      <Button title="Matches" variant="ghost" onPress={() => router.push('/vault/matches')} />
    </Screen>
  );
}
