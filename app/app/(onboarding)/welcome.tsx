import React, { useRef, useState } from 'react';
import { ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { Screen } from '../../src/ui';
import { Mochi } from '../../src/components/Mochi';
import { AuthBody, AuthTitle, Heart } from '../../src/components/AuthBits';
import { PrimaryPill, TextLink } from '../../src/components/AuthButtons';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii } from '../../src/theme/tokens';
import { markSeenWelcome } from '../../src/lib/authFlow';
import { useT } from '../../src/i18n';
import { useWindowClass } from '../../src/lib/windowClass';
import { formatClockMinutes, useUses24h } from '../../src/lib/clockFormat';

const PROMISES = [
  { tint: 'blush', title: 'Just the two of you', body: 'No feeds, no followers, no strangers.' },
  { tint: 'lavender', title: 'Gentle by design', body: 'No streaks, no guilt, quiet at night.' },
  { tint: 'butter', title: 'Yours to keep', body: 'Leave or delete anytime, no strings.' },
] as const;

function PageOne() {
  const { c } = useTheme();
  const { short } = useWindowClass();
  const mochi = short ? 80 : 130;
  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }} accessible accessibilityLabel="Two Mochis with a heart between them">
        <Mochi mood="happy" color="#FBC9D5" size={mochi} />
        <View style={{ marginHorizontal: -6, marginTop: short ? -18 : -30 }}><Heart size={24} color={c.primary} /></View>
        <Mochi mood="happy" color="#DCCBFF" size={mochi} />
      </View>
      <View style={{ gap: 12, alignItems: 'center', paddingHorizontal: 8 }}>
        <AuthTitle>{'Close, even\nfar apart'}</AuthTitle>
        <AuthBody>See their sky, send a heart, feel it land. Farbeat is a tiny private place made for two.</AuthBody>
      </View>
    </View>
  );
}

function PageTwo() {
  const { c } = useTheme();
  const t = useT();
  const demoTime = formatClockMinutes(639, useUses24h());
  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 20 }}>
      <View accessible accessibilityLabel={t('onboarding.welcome.demo.a11y', { time: demoTime })}
        style={{ width: 260, backgroundColor: c.sky, borderRadius: radii.hero, padding: 18, gap: 6, borderWidth: 1, borderColor: c.border }}>
        <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text }}>{t('onboarding.welcome.demo.title')}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          {/* R15-61: '10:39 am' (12-hour) is wider than the room beside the sun; let the time shrink instead of running under it */}
          <View style={{ flexShrink: 1, marginRight: 8 }}>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ fontFamily: fonts.number, fontSize: 44, lineHeight: 50, color: c.text }}>{demoTime}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.text }}>{t('onboarding.welcome.demo.weather')}</Text>
          </View>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFD36B', flexShrink: 0 }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 6 }}>
          <Mochi mood="missing" color="#DCCBFF" size={64} />
          <View style={{ backgroundColor: c.surface, borderRadius: radii.pill, paddingHorizontal: 14, paddingVertical: 8 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.text }}>{t('onboarding.welcome.demo.vibe')}</Text>
          </View>
        </View>
      </View>
      <View style={{ gap: 12, alignItems: 'center', paddingHorizontal: 8 }}>
        <AuthTitle>Feel their day</AuthTitle>
        <AuthBody>Their time, weather and mood at a glance. Tap a heart and they feel it, even while they sleep.</AuthBody>
      </View>
    </View>
  );
}

function PageThree() {
  const { c, mode } = useTheme();
  return (
    <View style={{ flex: 1, justifyContent: 'center', gap: 16 }}>
      <View style={{ gap: 10 }}>
        {PROMISES.map((p) => (
          <View key={p.title} accessible style={{ backgroundColor: c[p.tint], borderRadius: radii.card, paddingVertical: 12, paddingHorizontal: 16, borderWidth: mode === 'oled' ? 1.5 : 0, borderColor: c.text }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{p.title}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.text }}>{p.body}</Text>
          </View>
        ))}
      </View>
      <View style={{ gap: 10, alignItems: 'center', paddingHorizontal: 8 }}>
        <AuthTitle size={32}>Made for two, private by design</AuthTitle>
        <AuthBody>You will invite your person in a moment. One of you can start, the other joins with a code.</AuthBody>
      </View>
    </View>
  );
}

export default function Welcome() {
  const { c, mode } = useTheme();
  const router = useRouter();
  const reduce = useReducedMotion();
  const ref = useRef<React.ElementRef<typeof ScrollView>>(null);
  const [w, setW] = useState(0);
  const [page, setPage] = useState(0);
  const { short } = useWindowClass();

  const go = (path: '/(onboarding)/sign-up' | '/(onboarding)/log-in') => { markSeenWelcome(); router.push(path as never); };
  const next = () => ref.current?.scrollTo({ x: (page + 1) * w, animated: !reduce });
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => { if (w) setPage(Math.round(e.nativeEvent.contentOffset.x / w)); };
  const topLabel = page === 0 ? 'Log in' : page === 1 ? 'Skip' : '';
  const onTop = () => (page === 0 ? go('/(onboarding)/log-in') : ref.current?.scrollTo({ x: 2 * w, animated: !reduce }));

  // R15-25: in a short window (split-screen, landscape) the page slot between the top link and the buttons was only
  // ~60 dp, so each page scrolled inside a sliver and the title was cut mid-line. There the whole screen scrolls as
  // one column instead and every page keeps its natural height.
  const Column = short ? ScrollView : View;
  return (
    <Screen style={{ paddingHorizontal: 24 }}>
      <Column style={{ flex: 1 }} {...(short ? { contentContainerStyle: { flexGrow: 1 }, showsVerticalScrollIndicator: false } : null)}>
      <View style={{ height: 44, alignItems: 'flex-end', justifyContent: 'center' }}>
        {topLabel ? <TextLink label={topLabel} onPress={onTop} a11y={page === 0 ? 'Log in' : 'Skip to the last page'} /> : null}
      </View>
      <View style={short ? undefined : { flex: 1 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 && (
          <ScrollView ref={ref} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onEnd} accessibilityLabel={`Welcome, page ${page + 1} of 3`}>
            {[<PageOne key="1" />, <PageTwo key="2" />, <PageThree key="3" />].map((p, i) => (
              short ? <View key={i} style={{ width: w, paddingVertical: 8 }}>{p}</View>
                : <ScrollView key={i} style={{ width: w }} contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false}>{p}</ScrollView>
            ))}
          </ScrollView>
        )}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, marginVertical: 14 }} accessible accessibilityLabel={`Page ${page + 1} of 3`}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ width: i === page ? 28 : 8, height: 8, borderRadius: 4, backgroundColor: i === page ? c.primary : mode === 'light' ? '#E9C9D2' : c.border }} />
        ))}
      </View>
      {page === 0 && <PrimaryPill title="Get started" onPress={() => go('/(onboarding)/sign-up')} />}
      {page === 1 && <PrimaryPill title="Next" onPress={next} />}
      {page === 2 && <PrimaryPill title="Create our space" onPress={() => go('/(onboarding)/sign-up')} />}
      <View style={{ height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <TextLink label="I already have an account" onPress={() => go('/(onboarding)/log-in')} />
      </View>
      </Column>
    </Screen>
  );
}
