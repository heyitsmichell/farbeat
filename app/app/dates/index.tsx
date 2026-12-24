// Date nights: the next one, "Pick for us", the swipe deck and the library. Two panes on an expanded window.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import Svg, { Defs, LinearGradient, Rect, Stop, Ellipse } from 'react-native-svg';
import { Camera, ChevronRight, Layers, Shuffle, type LucideIcon } from 'lucide-react-native';
import { Body, Button, H1, PressableScale, Screen } from '../../src/ui';
import { BackRow } from '../../src/components/PlaceholderScreen';
import { TwoPane } from '../../src/components/TwoPane';
import { DateDetail } from '../../src/components/dates/DateDetail';
import { KitRow, KitTile, Tag } from '../../src/components/dates/KitCards';
import { QueryNotice } from '../../src/components/dates/Loading';
import { MochiPair } from '../../src/components/dates/look';
import { useT } from '../../src/i18n';
import { useUses24h } from '../../src/lib/clockFormat';
import { pickDateForUs, type DateNights } from '../../src/lib/datesApi';
import {
  bothTimes, dateClockKept, DATES_PART2_ROUTES, DATES_PART3_ROUTES, FILTERS, filterKits, groupKits, weekdayIndex, type DateFilter, type GroupKey,
} from '../../src/lib/dates';
import { DateProSheet } from '../../src/components/dates/DateProSheet';
import { useIsLive } from '../../src/lib/pro';
import { saveAsideKey } from '../../src/lib/dateLive';
import { prefs } from '../../src/lib/mmkv';
import { useDateNights, useLike } from '../../src/lib/datesHooks';
import { friendlyError } from '../../src/lib/errors';
import { useNow, usePeople } from '../../src/lib/visitHooks';
import { dayDiff, instantToZoned, type VisitParts } from '../../src/lib/visitLogic';
import { useWindowClass } from '../../src/lib/windowClass';
import { dayText } from '../../src/components/visit/format';
import { useTheme } from '../../src/theme/useTheme';
import { haptics } from '../../src/theme/haptics';
import { fonts, radii, spacing } from '../../src/theme/tokens';

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const GROUP_TITLE: Record<GroupKey, 'dates.groupMatched' | 'dates.groupMine' | 'dates.groupFree' | 'dates.groupMore'> = {
  matched: 'dates.groupMatched', mine: 'dates.groupMine', free: 'dates.groupFree', more: 'dates.groupMore',
};
const FILTER_LABEL: Record<DateFilter, 'dates.filterAll' | 'dates.filterShort' | 'dates.filterFree' | 'dates.filterQuiet'> = {
  all: 'dates.filterAll', short: 'dates.filterShort', free: 'dates.filterFree', quiet: 'dates.filterQuiet',
};

/** The sky behind "Can't decide?" and the next date. */
function SkyHero({ children }: { children: React.ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ borderRadius: radii.hero, overflow: 'hidden', borderWidth: 3, borderColor: c.edgeSoft, marginBottom: spacing.md }}>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
          <Defs><LinearGradient id="hero" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={c.sky} /><Stop offset="0.55" stopColor={c.lavender} /><Stop offset="1" stopColor={c.butter} /></LinearGradient></Defs>
          <Rect x={0} y={0} width={100} height={100} fill="url(#hero)" />
          <Ellipse cx={80} cy={104} rx={30} ry={17} fill={c.surface} />
        </Svg>
      </View>
      <View style={{ padding: spacing.lg, gap: spacing.xs }}>{children}</View>
    </View>
  );
}

function ActionRow({ icon: Icon, title, line, disabled, onPress }: { icon: LucideIcon; title: string; line: string; disabled?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressableScale onPress={onPress} disabled={disabled} haptic accessibilityRole="link" accessibilityLabel={`${title}, ${line}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 72, padding: spacing.md, marginBottom: spacing.md, borderRadius: radii.card, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface }}>
      <Icon size={24} color={c.text} strokeWidth={2.2} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{title}</Text>
        <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: c.textMuted }}>{line}</Text>
      </View>
      <ChevronRight size={20} color={c.text} />
    </PressableScale>
  );
}

export default function DateLibrary() {
  const { c } = useTheme();
  const t = useT();
  const router = useRouter();
  const expanded = useWindowClass().cls === 'expanded';
  const wide = useWindowDimensions().fontScale >= 1.35;
  const q = useDateNights();
  const { zones, partner } = usePeople();
  const use24 = useUses24h();
  const now = useNow();
  const { like, error: likeError } = useLike();
  const [filter, setFilter] = useState<DateFilter>('all');
  const [picked, setPicked] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const flying = useRef(false);
  // `date`: a tapped "planned" or reminder push. `top`: a date was just set.
  const { date, top } = useLocalSearchParams<{ date?: string; top?: string }>();
  const list = useRef<ScrollViewInstance>(null);
  const opened = useRef<string | null>(null);
  const busyMoment = useIsLive();
  const [asked, setAsked] = useState(false);

  const data: DateNights | undefined = q.data;
  const blurs = useRef(0); // times this screen has lost focus
  const open = (kitId: string) => (expanded ? setPicked(kitId) : router.push(`/dates/${kitId}` as never));
  const pick = async () => {
    if (flying.current) return;
    flying.current = true; setPicking(true); setPickError(null);
    const before = blurs.current;
    try {
      const { kit_id } = await pickDateForUs();
      if (blurs.current === before) open(kit_id); // they have gone elsewhere: do not pull them back
    }
    catch (e) { setPickError(friendlyError(e)); }
    finally { flying.current = false; setPicking(false); }
  };
  // Waits for a fresh answer, then opens the planned date once. A plan that is gone leaves the library.
  useEffect(() => {
    if (!date || opened.current === date || !data || q.isFetching) return;
    opened.current = date;
    if (data.planned?.id === date && data.planned.kit_id) open(data.planned.kit_id);
  }, [date, data, q.isFetching]); // eslint-disable-line react-hooks/exhaustive-deps
  // Back from setting a date: show the top, and in two panes the planned date beside it.
  useEffect(() => {
    if (!top) return;
    setPicked(null);
    list.current?.scrollTo({ y: 0, animated: false });
  }, [top]);
  // "Not now" is set on another screen, so it is read again every time this one comes back.
  const unsaved = q.data && !q.data.live ? q.data.to_save ?? null : null;
  const [setAside, setSetAside] = useState<string | null>(null);
  const [focus, setFocus] = useState(0);
  useFocusEffect(useCallback(() => {
    setFocus((n) => n + 1);
    return () => { blurs.current += 1; };
  }, []));
  useEffect(() => { setSetAside(unsaved && prefs.getBool(saveAsideKey(unsaved.id)) === true ? unsaved.id : null); }, [unsaved?.id, focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = unsaved && unsaved.id !== setAside ? unsaved : null;
  const toggleLike = async (kitId: string, liked: boolean) => { if ((await like(kitId, liked))?.new_match) haptics.dateMatch(); };

  const planned = data?.planned ?? null;
  const live = DATES_PART2_ROUTES ? data?.live ?? null : null;
  const times = planned ? bothTimes(new Date(planned.planned_at), zones) : null;
  // "Sat 8:00 pm" within a week, "Sat, Jan 9, 8:00 pm" further out.
  const whenText = (p: VisitParts) => (Math.abs(dayDiff(instantToZoned(now, zones.mine), p)) < 7
    ? `${t(`listen.date.shortWeekdays.${DAY_KEYS[weekdayIndex(p)]}`)} ${dateClockKept(p, use24)}`
    : `${dayText(p, now)}, ${dateClockKept(p, use24)}`);
  const mine = times ? whenText(times.mine) : '';
  // Their day is only said when it is not mine.
  const theirs = times ? (dayDiff(times.mine, times.theirs) === 0 ? dateClockKept(times.theirs, use24) : whenText(times.theirs)) : '';
  const theirsLine = partner ? t('dates.forName', { time: theirs, name: partner }) : t('dates.forThem', { time: theirs });
  const groups = data ? groupKits(filterKits(data.kits, filter)) : [];
  const selected = expanded ? picked ?? planned?.kit_id ?? data?.kits[0]?.id ?? null : null;
  const error = pickError ?? likeError;
  const heroTitle = { fontFamily: fonts.display, fontSize: 24, color: c.text } as const;
  const heroLine = { fontFamily: fonts.semibold, fontSize: 14, color: c.text } as const;
  const unseen = data?.swipe_left ?? 0;

  const left = (
    <ScrollView ref={list} showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl }}>
      <BackRow />
      <H1 style={{ marginBottom: spacing.xs }}>{t('dates.title')}</H1>
      <Body muted style={{ marginBottom: spacing.md }}>{t(data?.together ? 'dates.subtitleTogether' : 'dates.subtitle')}</Body>
      {!data || q.isError ? <QueryNotice q={q} /> : null}
      {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ fontFamily: fonts.semibold, fontSize: 14, color: c.text, marginBottom: spacing.sm }}>{error}</Text> : null}
      {data ? (
        <>
          {live ? (
            <SkyHero>
              <Text style={heroLine}>{t('dates.goingOn')}</Text>
              <Text style={heroTitle}>{live.title}</Text>
              <Button title={t('dates.carryOn')} onPress={() => router.push(`/dates/live/${live.id}` as never)} />
            </SkyHero>
          ) : null}
          {planned && times ? (
            <SkyHero>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: c.text }}>{t('dates.nextDate')}</Text>
                <PressableScale onPress={() => router.push(`/dates/plan?kit=${planned.kit_id ?? ''}` as never)} accessibilityLabel={t('dates.changeA11y')}
                  style={{ minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: c.surface, justifyContent: 'center' }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link }}>{t('dates.change')}</Text>
                </PressableScale>
              </View>
              <Text maxFontSizeMultiplier={1.3} style={heroTitle}>{planned.title}</Text>
              <Text style={heroLine}>{t('dates.forYou', { time: mine })}</Text>
              <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: c.text }}>{theirsLine}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.sm }}>
                {planned.kit_id ? <Button title={t('dates.getReady')} onPress={() => open(planned.kit_id!)} /> : <View />}
                {wide ? null : <MochiPair size={48} />}
              </View>
            </SkyHero>
          ) : live ? null : (
            <SkyHero>
              <Text maxFontSizeMultiplier={1.3} accessibilityRole="header" style={heroTitle}>{t('dates.cantDecide')}</Text>
              <Text style={[heroLine, { maxWidth: wide ? undefined : '60%' }]}>{t('dates.cantDecideBody')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.sm }}>
                <Button title={t(picking ? 'dates.picking' : 'dates.pickForUs')} onPress={() => { void pick(); }} disabled={picking} />
                {wide ? null : <MochiPair size={52} />}
              </View>
            </SkyHero>
          )}
          {keep ? <ActionRow icon={Camera} title={t('dates.keepTitle')} line={t('dates.keepLine', { title: keep.title })} onPress={() => router.push(`/dates/live/${keep.id}` as never)} /> : null}
          {planned || live ? <ActionRow icon={Shuffle} title={t('dates.pickForUs')} line={t(picking ? 'dates.picking' : 'dates.pickForUsRow')} disabled={picking} onPress={() => { void pick(); }} /> : null}
          <ActionRow icon={Layers} title={t('dates.swipeTitle')} line={unseen ? t('dates.unseen', { count: unseen }) : t('dates.unseenNone')} onPress={() => router.push('/dates/swipe' as never)} />
          <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm }}>
            {FILTERS.map((f) => (
              <PressableScale key={f} onPress={() => setFilter(f)} accessibilityRole="radio" accessibilityLabel={t(FILTER_LABEL[f])} accessibilityState={{ selected: filter === f, checked: filter === f }}
                style={{ minHeight: 44, paddingHorizontal: spacing.lg, borderRadius: radii.pill, borderWidth: 2, borderColor: filter === f ? c.primary : c.edgeButton, backgroundColor: filter === f ? c.blushTint : c.surface, justifyContent: 'center' }}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 13, color: filter === f ? c.link : c.text }}>{t(FILTER_LABEL[f])}</Text>
              </PressableScale>
            ))}
          </View>
          {!groups.length ? <Body muted style={{ textAlign: 'center', marginTop: spacing.xl }}>{t(data.kits.length ? 'dates.noneMatch' : 'dates.empty')}</Body> : null}
          {groups.map((g) => (
            <View key={g.key}>
              <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ fontFamily: fonts.display, fontSize: 22, color: c.text, marginTop: spacing.md, marginBottom: spacing.sm }}>{t(GROUP_TITLE[g.key])}</Text>
              {g.key === 'more' ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
                  {g.kits.map((k) => <KitTile key={k.id} kit={k} single={wide} selected={selected === k.id} onOpen={() => open(k.id)} />)}
                </View>
              ) : g.kits.map((k) => <KitRow key={k.id} kit={k} selected={selected === k.id} onOpen={() => open(k.id)} onLike={() => { void toggleLike(k.id, k.liked !== true); }} />)}
            </View>
          ))}
          {DATES_PART3_ROUTES ? (
            <View style={{ marginTop: spacing.md }}>
              {([['dates.makeOwn', '/dates/new'], ['dates.pastDates', '/dates/past']] as const).map(([key, href]) => (
                <PressableScale key={href} onPress={() => { if (href === '/dates/new' && !data.pro) setAsked(true); else router.push(href as never); }} accessibilityRole="link" accessibilityLabel={data.pro ? t(key) : `${t(key)}, ${t('dates.proA11y')}`}
                  style={{ minHeight: 44, flexDirection: 'row', gap: spacing.sm, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.link }}>{t(key)}</Text>
                  {data.pro ? null : <Tag kind="pro" />}
                </PressableScale>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );

  return (
    <Screen style={{ padding: 0 }} wide={expanded}>
      <DateProSheet visible={asked && !busyMoment && !data?.pro} onClose={() => setAsked(false)} />
      <TwoPane showRight={!!selected} left={left} right={selected ? <DateDetail key={selected} kitId={selected} partner={partner} embedded /> : null} />
    </Screen>
  );
}
