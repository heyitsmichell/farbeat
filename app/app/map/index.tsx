// "Our world": the map and the same places as a list. Drawn on the phone; it never asks where anyone is.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { Star } from 'lucide-react-native';
import { BackIcon, HeartIcon } from '../../src/components/icons';
import { InlineError } from '../../src/components/InlineError';
import { TwoPane } from '../../src/components/TwoPane';
import { Choices, MapToastBar, TextButton } from '../../src/components/map/Bits';
import { AddWidgetRow } from '../../src/components/map/AddWidgetRow';
import { PlaceList, type ListFilter } from '../../src/components/map/PlaceList';
import { PlaceSheet } from '../../src/components/map/PlaceSheet';
import { WorldMap } from '../../src/components/map/WorldMap';
import { Sheet } from '../../src/components/visit/Sheet';
import { useT } from '../../src/i18n';
import { fitMapHeight } from '../../src/lib/mapFit';
import { distanceText, useDistanceUnit } from '../../src/lib/distanceUnits';
import { ERROR_COPY } from '../../src/lib/errors';
import { goBack } from '../../src/lib/goBack';
import { useMyCouple } from '../../src/lib/AppProvider';
import { useMapState, useWorld } from '../../src/lib/mapApi';
import { headlineOf, pinsOf, type Pin, type World } from '../../src/lib/mapLogic';
import type { Marker } from '../../src/lib/mapGeometry';
import { introSeen, markIntroSeen } from '../../src/lib/mapStore';
import { usePeople } from '../../src/lib/visitHooks';
import { useWindowClass } from '../../src/lib/windowClass';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, spacing } from '../../src/theme/tokens';
import { Body, Button, Caption, H1, IconButton, LoadingSkeleton, Screen } from '../../src/ui';

export default function OurWorld() {
  const t = useT();
  const router = useRouter();
  const { partner, myId } = usePeople();
  const { cls, height } = useWindowClass();
  const { fontScale } = useWindowDimensions();
  const big = fontScale >= 1.35;
  const wide = cls === 'expanded' && !big;
  const state = useMapState();
  const off = state.data?.enabled === false;
  const couple = useMyCouple();
  const alone = couple.isSuccess && couple.data?.couple.status !== 'active';
  const q = useWorld(!off);
  const world = q.data;
  const [view, setView] = useState<'map' | 'list'>('map');
  const [filter, setFilter] = useState<ListFilter>('all');
  const [pins, setPins] = useState<Pin[] | null>(null);
  const [intro, setIntro] = useState(false);
  const [focused, setFocused] = useState(false);
  const [rowShown, setRowShown] = useState(false);
  const [room, setRoom] = useState(0);
  const [below, setBelow] = useState(0);
  const toChoose = useRef(false);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  const wantsIntro = focused && !!world && !q.isFetching && !world.mine && !!myId && !intro && !introSeen(myId);
  useEffect(() => { if (wantsIntro) { markIntroSeen(myId); setIntro(true); } }, [wantsIntro, myId]);

  const add = () => router.push('/map/add' as Href);
  const onMarker = (m: Marker) => { if (m.pins.length) setPins(m.pins); else router.push('/map/city' as Href); };
  const switcher = <Choices hug={!big} label={t('map.view.switch')} value={view} onChange={setView} stack={fontScale >= 1.8} options={[{ key: 'map', label: t('map.view.map') }, { key: 'list', label: t('map.view.list') }]} />;
  const top = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm }}>
        <IconButton icon={BackIcon} label={t('map.back')} role="link" onPress={goBack} />
        {world && !wide && !big ? switcher : null}
      </View>
      <H1 style={{ marginBottom: spacing.sm }}>{t('map.title')}</H1>
      {world && !wide && big ? <View style={{ marginBottom: spacing.sm }}>{switcher}</View> : null}
      {q.isError && world ? <Caption style={{ marginBottom: spacing.sm }}>{q.fetchStatus === 'paused' || isOffline(q.error) ? t('map.status.offline') : t('map.status.stale')}</Caption> : null}
    </>
  );
  if (!world || off) {
    return (
      <Screen>
        {top}
        {alone ? <Body muted>{ERROR_COPY.NOT_PAIRED}</Body> : off ? <Body muted>{ERROR_COPY.MAP_OFF}</Body> : q.isError ? <InlineError message={t('map.status.failed')} busy={q.isFetching} onRetry={() => void q.refetch()} /> : <LoadingSkeleton rows={3} />}
      </Screen>
    );
  }
  const head = headlineOf(world);
  const start = head.kind === 'apart' && !head.met;
  const button = <Button title={t(start ? 'map.head.firstButton' : 'map.add')} onPress={add} />;
  const list = <PlaceList world={world} myId={myId} partner={partner} filter={wide ? 'all' : filter} onFilter={setFilter} chips={!wide} onPin={(p) => setPins([p])} />;
  const usual = Math.max(220, Math.min(430, height * (big ? 0.34 : 0.5)));
  // With "Keep this line close" shown, the map gives up what that row needs to open in full (QA-P2-260).
  const mapHeight = wide ? Math.max(280, height - 330) : rowShown ? fitMapHeight(usual, room, below) : usual;
  const picture = (
    <View style={{ gap: spacing.md, paddingBottom: spacing.md }}>
      <MapBox world={world} partner={partner} height={mapHeight} onMarker={onMarker} />
      <View onLayout={(e) => setBelow(Math.ceil(e.nativeEvent.layout.height))} style={{ gap: spacing.md }}>
        <Head world={world} partner={partner} />
        {big || !pinsOf(world.places).length ? null : <Legend />}
        {world.mine && world.theirs ? <AddWidgetRow userId={myId} partner={partner} onShown={setRowShown} /> : null}
      </View>
      {world.mine ? null : <TextButton title={t('map.intro.button')} onPress={() => router.push('/map/choose' as Href)} />}
    </View>
  );
  return (
    <Screen wide={wide}>
      {wide ? (
        <TwoPane showRight left={<View style={{ flex: 1 }}>{top}<ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>{picture}</ScrollView>{button}</View>}
          right={<ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>{list}</ScrollView>} />
      ) : (
        <>
          {top}
          <ScrollView keyboardShouldPersistTaps="handled" onLayout={(e) => setRoom(Math.floor(e.nativeEvent.layout.height))} style={{ flex: 1 }} showsVerticalScrollIndicator={false}>{view === 'map' ? picture : list}</ScrollView>
          {button}
        </>
      )}
      <MapToastBar />
      <PlaceSheet pins={pins} myId={myId} partner={partner} onClose={() => setPins(null)} />
      <Sheet visible={intro} title={t('map.intro.title')} onClose={() => setIntro(false)} onClosed={() => { if (toChoose.current) { toChoose.current = false; router.push('/map/choose' as Href); } }}>
        <Body muted style={{ textAlign: 'center' }}>{t('map.intro.body')}</Body>
        <Button title={t('map.intro.button')} onPress={() => { toChoose.current = true; setIntro(false); }} />
        <TextButton title={t('map.notNow')} onPress={() => setIntro(false)} />
      </Sheet>
    </Screen>
  );
}
const isOffline = (e: unknown) => /network|fetch|connection/i.test((e as Error | null)?.message ?? '');

function MapBox({ world, partner, height, onMarker }: { world: World; partner: string | null; height: number; onMarker: (m: Marker) => void }) {
  const [width, setWidth] = useState(0);
  return <View onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} style={{ height }}>{width ? <WorldMap world={world} partner={partner} size={{ width, height }} onMarker={onMarker} /> : null}</View>;
}

function Head({ world, partner }: { world: World; partner: string | null }) {
  const t = useT();
  const { c } = useTheme();
  const h = headlineOf(world);
  const unit = useDistanceUnit();
  const cities = (n: number, someday: number) => (someday ? t('map.head.withSomeday', { cities: t('map.head.cities', { count: n }), count: someday }) : t('map.head.cities', { count: n }));
  const [big, small] = h.kind === 'together' ? [t('map.head.together', { place: h.place }), cities(h.cities, h.someday)]
    : h.kind === 'same' ? [t('map.head.same'), null]
    : h.kind === 'apart' ? (h.met ? [t('map.apart', { km: distanceText(h.km, unit) }), null] : [t('map.head.first'), `${t('map.apart', { km: distanceText(h.km, unit) })}. ${t('map.head.firstSub')}`])
    : h.kind === 'waiting' ? [null, partner ? t('map.head.waitingName', { name: partner }) : t('map.head.waitingThey')]
    : h.kind === 'empty' ? [null, t('map.head.empty')]
    : [cities(h.cities, h.someday), null];
  return (
    <View style={{ alignItems: 'center', gap: 2 }}>
      {big ? <Text maxFontSizeMultiplier={1.5} style={{ fontFamily: fonts.display, fontSize: 22, color: c.text, textAlign: 'center' }}>{big}</Text> : null}
      {small ? <Body muted style={{ textAlign: 'center' }}>{small}</Body> : null}
    </View>
  );
}
function Legend() {
  const t = useT();
  const { c } = useTheme();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><HeartIcon size={16} color={c.primary} fill={c.primary} /><Caption>{t('map.legend.been')}</Caption></View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Star size={16} color="#7A5A1E" fill="#FFE7A8" /><Caption>{t('map.legend.someday')}</Caption></View>
    </View>
  );
}
