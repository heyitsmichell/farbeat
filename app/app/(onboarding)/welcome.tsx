import React, { useRef, useState } from 'react';
import { ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { Plane } from 'lucide-react-native';
import { Screen } from '../../src/ui';
import { Mochi } from '../../src/components/Mochi';
import { AuthBody, AuthTitle, Heart } from '../../src/components/AuthBits';
import { PrimaryPill, TextLink } from '../../src/components/AuthButtons';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii } from '../../src/theme/tokens';
import { markSeenWelcome } from '../../src/lib/authFlow';
import { useT } from '../../src/i18n';
import { pageAt } from '../../src/lib/pager';
import { useWindowClass } from '../../src/lib/windowClass';
import { formatClockMinutes, useUses24h } from '../../src/lib/clockFormat';
import { useMochiColours } from '../../src/lib/mochiColours';

const PROMISES = [
  { tint: 'blush', title: 'Just the two of you', body: 'No feeds, no followers, no strangers.' },
  { tint: 'lavender', title: 'Gentle by design', body: 'No streaks, no guilt, quiet at night.' },
  { tint: 'butter', title: 'Yours to keep', body: 'Leave or delete anytime, no strings.' },
] as const;

/** `tight`: a low page slot, so the pictures shrink to leave room for the words. */
function PageOne({ tight }: { tight: boolean }) {
  const { me: mochiMe, them: mochiThem, meWear, themWear } = useMochiColours();
  const { c } = useTheme();
  const mochi = tight ? 80 : 130;
  return (
    <View style={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: tight ? 12 : 20 }}>
      <View style={{ alignItems: 'center' }} accessible accessibilityLabel="Two Mochis with a heart between them">
        <Heart size={24} color={c.primary} />
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Mochi mood="happy" color={mochiThem} wear={themWear} size={mochi} />
          <Mochi mood="happy" color={mochiMe} wear={meWear} size={mochi} />
        </View>
      </View>
      <View style={{ gap: 12, alignItems: 'center', paddingHorizontal: 8 }}>
        <AuthTitle>{'Close, even\nfar apart'}</AuthTitle>
        <AuthBody>See their sky, send a heart, feel it land. Farbeat is a tiny private place made for two.</AuthBody>
      </View>
    </View>
  );
}

function PageTwo({ tight }: { tight: boolean }) {
  const { them: mochiThem, themWear } = useMochiColours();
  const { c } = useTheme();
  const t = useT();
  const demoTime = formatClockMinutes(639, useUses24h());
  return (
    <View style={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: tight ? 12 : 20 }}>
      <View accessible accessibilityLabel={t('onboarding.welcome.demo.a11y', { time: demoTime })} style={{ width: '100%', maxWidth: 308, gap: tight ? 8 : 14 }}>
        <View style={{ backgroundColor: c.sky, borderRadius: radii.hero, paddingVertical: tight ? 12 : 18, paddingLeft: 20, paddingRight: 16, borderWidth: 1, borderColor: c.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
            {/* R15-61: '10:39 am' (12-hour) is wider than the room beside the sun; let the time shrink instead of running under it */}
            <View style={{ flexShrink: 1, marginRight: 8 }}>
              <Text style={{ fontFamily: fonts.display, fontSize: 22, color: c.text }}>{t('onboarding.welcome.demo.title')}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ fontFamily: fonts.number, fontSize: 44, lineHeight: 50, color: c.text }}>{demoTime}</Text>
              <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.text }}>{t('onboarding.welcome.demo.weather')}</Text>
            </View>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: '#FFE7A8', flexShrink: 0 }} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8, marginTop: 4 }}>
            <View style={{ flexShrink: 1, minWidth: 150, backgroundColor: c.surface, borderRadius: radii.pill, paddingHorizontal: 18, paddingVertical: 6 }}>
              <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link }}>{t('onboarding.welcome.demo.vibe')}</Text>
            </View>
            <Mochi mood="happy" color={mochiThem} wear={themWear} size={tight ? 64 : 92} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.surface, borderRadius: radii.md, borderWidth: 1.5, borderColor: c.border, paddingHorizontal: 18, paddingVertical: 10 }}>
          <Plane size={22} color={c.text} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{t('onboarding.welcome.demo.visit')}</Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: c.textMuted }}>{t('onboarding.welcome.demo.visitNote')}</Text>
          </View>
        </View>
      </View>
      <View style={{ gap: 12, alignItems: 'center', paddingHorizontal: 8 }}>
        <AuthTitle>Feel their day</AuthTitle>
        <AuthBody>{t('onboarding.welcome.body')}</AuthBody>
      </View>
    </View>
  );
}

function PageThree() {
  const { c, mode } = useTheme();
  return (
    <View style={{ flexGrow: 1, justifyContent: 'center', gap: 16 }}>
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
  const [h, setH] = useState(0);
  const { short } = useWindowClass();
  const tight = short || (h > 0 && h < 500);

  const go = (path: '/(onboarding)/sign-up' | '/(onboarding)/log-in') => { markSeenWelcome(); router.push(path as never); };
  // The page is set here too: a jump without animation reports no scroll end.
  const show = (i: number) => { setPage(i); ref.current?.scrollTo({ x: i * w, animated: !reduce }); };
  const next = () => show(page + 1);
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = pageAt(e.nativeEvent.contentOffset.x, e.nativeEvent.layoutMeasurement.width, w);
    if (i !== null) setPage(i);
  };
  // Folding changes the page width; the pager keeps its pixel offset, so put the current page back (QA-P2-250).
  const onContentWidth = (total: number) => { if (w && Math.abs(total - 3 * w) < 2) ref.current?.scrollTo({ x: page * w, animated: false }); };
  const topLabel = page === 0 ? 'Log in' : page === 1 ? 'Skip' : '';
  const onTop = () => (page === 0 ? go('/(onboarding)/log-in') : show(2));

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
      <View style={short ? undefined : { flex: 1 }} onLayout={(e) => { setW(e.nativeEvent.layout.width); setH(e.nativeEvent.layout.height); }}>
        {w > 0 && (
          <ScrollView ref={ref} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onEnd} onContentSizeChange={onContentWidth} accessibilityLabel={`Welcome, page ${page + 1} of 3`}>
            {[<PageOne key="1" tight={tight} />, <PageTwo key="2" tight={tight} />, <PageThree key="3" />].map((p, i) => (
              short ? <View key={i} style={{ width: w, paddingVertical: 8 }}>{p}</View>
                : <ScrollView key={i} style={{ width: w }} contentContainerStyle={{ flexGrow: 1 }}>{p}</ScrollView>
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
