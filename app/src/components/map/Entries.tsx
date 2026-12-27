// The ways into "Our world" from other screens. Each shows nothing until the map is open for this couple.
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { ChevronRight, Globe, MapPin } from 'lucide-react-native';
import { useT } from '../../i18n';
import type { City, CityHit } from '../../lib/cities';
import { distanceText, useDistanceUnit } from '../../lib/distanceUnits';
import { useMapOn, useMapState, useMemoryPlace, useWorld } from '../../lib/mapApi';
import { cityForDay, headlineOf, monthText, photosLeft, type World } from '../../lib/mapLogic';
import { usePeople } from '../../lib/visitHooks';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { Body, Button, Caption, Card, PressableScale, StickerTile, TileIcon, TileText } from '../../ui';
import { Sheet } from '../visit/Sheet';
import { TextButton } from './Bits';
import { CitySheet } from './CitySheet';
import { WorldMap } from './WorldMap';

/** The tile on Us. */
export function OurWorldTile() {
  const t = useT();
  const router = useRouter();
  const on = useMapOn();
  const { partner } = usePeople();
  const world = useWorld(on).data;
  const unit = useDistanceUnit();
  if (!on) return null;
  const h = world ? headlineOf(world) : null;
  const caption = h?.kind === 'apart' ? t('map.apart', { km: distanceText(h.km, unit) }) : h?.kind === 'together' ? t('map.head.together', { place: h.place }) : h?.kind === 'same' ? t('map.head.same') : t('map.us.caption');
  return (
    <PressableScale onPress={() => router.push('/map' as Href)} haptic accessibilityLabel={t('map.us.a11y', { caption })} accessibilityRole="link">
      <StickerTile pastel="sky" style={{ minHeight: 96, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View style={{ flex: 1, gap: 6 }}>
          <TileIcon icon={Globe} />
          <View>
            <TileText style={{ fontFamily: fonts.bold, fontSize: 16 }}>{t('map.title')}</TileText>
            <TileText style={{ fontFamily: fonts.medium, fontSize: 13 }}>{caption}</TileText>
          </View>
        </View>
        {world ? <WorldMap world={world} partner={partner} size={{ width: 132, height: 76 }} plain /> : null}
      </StickerTile>
    </PressableScale>
  );
}

/** The row in Settings. */
export function YourCityRow() {
  const t = useT();
  const { c } = useTheme();
  const router = useRouter();
  const on = useMapOn();
  const mine = useWorld(on).data?.mine;
  if (!on) return null;
  const line = !mine ? t('map.city.rowNone') : t(mine.hidden ? 'map.city.rowHidden' : 'map.city.row', { city: mine.label });
  return (
    <PressableScale onPress={() => router.push('/map/city' as Href)} accessibilityRole="link" accessibilityLabel={`${t('map.city.title')}. ${line}`}>
      <Card quiet style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <MapPin size={20} color={c.textMuted} />
        <View style={{ flex: 1 }}><Body>{t('map.city.title')}</Body><Caption>{line}</Caption></View>
        <ChevronRight size={18} color={c.textMuted} />
      </Card>
    </PressableScale>
  );
}

function CityLine({ city, action, onPress, disabled }: { city: string | null; action: string; onPress: () => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <PressableScale onPress={onPress} disabled={disabled} accessibilityLabel={city ? `${city}. ${action}` : action}
      style={{ minHeight: 52, borderRadius: radii.input, borderWidth: 1.5, borderColor: c.edgeRose, backgroundColor: c.surface, paddingHorizontal: 14, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
      {city ? <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{city}</Text> : null}
      <Text style={{ fontFamily: fonts.bold, fontSize: city ? 15 : 16, color: c.link }}>{action}</Text>
    </PressableScale>
  );
}

/** "PLACE (OPTIONAL)" on Add a memory. Suggests the city of the visit that day; `onChange(null)` = no place. */
export function MemoryPlaceField({ day, today, onChange, onPicked, disabled }: { day: string; today: string; onChange: (city: City | null) => void; onPicked?: (newLine: boolean) => void; disabled?: boolean }) {
  const t = useT();
  const { c } = useTheme();
  const on = useMapOn();
  const world = useWorld(on).data;
  const [own, setOwn] = useState<{ city: City | null } | null>(null); // my own choice beats every suggestion
  const [open, setOpen] = useState(false);
  const hint = world ? cityForDay(world, day, today) : null;
  const city = own ? own.city : hint?.city ?? null;
  const tell = useRef(onChange);
  tell.current = onChange;
  const id = city?.id;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { tell.current(on ? city : null); }, [on, id]);
  if (!on) return null;
  const line = !city ? null : own ? t('map.memory.joins') : hint?.month ? t('map.memory.fromVisit', { month: (monthText(hint.month) ?? '').split(' ')[0] }) : t('map.memory.fromNow');
  const pick = (next: City | null) => { setOwn({ city: next }); setOpen(false); if (next) onPicked?.(!city); };
  return (
    <View style={{ marginTop: spacing.md, gap: spacing.xs }}>
      <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 1, color: c.textMuted }}>{t('map.memory.label')}</Text>
      <CityLine city={city?.label ?? null} action={t(city ? 'map.memory.change' : 'map.memory.pick')} onPress={() => { Keyboard.dismiss(); setOpen(true); }} disabled={disabled} />
      {line ? <Caption>{line}</Caption> : null}
      <CitySheet visible={open} title={t('map.list.wherePhoto')} onPick={pick} onClose={() => setOpen(false)} onClear={city ? () => pick(null) : undefined} />
    </View>
  );
}

/** "Lisbon / See it on your map" on a memory. */
export function MemoryPlaceCard({ memoryId }: { memoryId: string }) {
  const t = useT();
  const { c } = useTheme();
  const router = useRouter();
  const place = useMemoryPlace(memoryId);
  if (!place) return null;
  return (
    <PressableScale onPress={() => router.push('/map' as Href)} accessibilityRole="link" accessibilityLabel={`${place.label}. ${t('map.memory.see')}`}
      style={{ marginTop: spacing.md, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radii.md, backgroundColor: c.surfaceAlt }}>
      <MapPin size={20} color={c.link} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{place.label}</Text>
        <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: c.link }}>{t('map.memory.see')}</Text>
      </View>
      <ChevronRight size={18} color={c.textMuted} />
    </PressableScale>
  );
}

const cityOfVisit = (w: World | undefined, visitId: string): City | null => {
  const row = w?.places.find((p) => p.visit_id === visitId);
  if (row) return { id: row.city_id, label: row.label, region: row.region, lat: row.lat, lon: row.lon };
  const tr = w?.trip;
  return tr?.visit_id === visitId && tr.city_id && tr.label && tr.lat !== null && tr.lon !== null ? { id: tr.city_id, label: tr.label, region: tr.region, lat: tr.lat, lon: tr.lon } : null;
};
/** Under WHERE in the visit planner. `picked` is only set by a choice made here, so an untouched visit is never written to. */
export function VisitCityField({ visitId, picked, onPick, disabled, past }: { visitId: string; picked: City | null; onPick: (city: CityHit) => void; disabled?: boolean; past?: boolean }) {
  const t = useT();
  const on = useMapOn();
  const world = useWorld(on).data;
  const [open, setOpen] = useState(false);
  if (!on) return null;
  const city = picked ?? cityOfVisit(world, visitId);
  return (
    <View style={{ marginBottom: spacing.md, gap: spacing.xs }}>
      <TextButton title={t(city ? 'map.city.change' : 'map.visit.pick')} onPress={() => { Keyboard.dismiss(); setOpen(true); }} disabled={disabled} />
      {city ? <Caption style={{ textAlign: 'center' }}>{t('map.visit.picked', { city: city.label })}</Caption> : null}
      <CitySheet visible={open} title={t(past ? 'map.list.whereVisit' : 'map.list.whereVisitAhead')} onPick={(next) => { setOpen(false); onPick(next); }} onClose={() => setOpen(false)} />
    </View>
  );
}

/** How long Save waits for the count: an offline phone pauses the question, so it may never answer. */
const COUNT_WAIT_MS = 4000;

/** Free photo memories. `allow(isPro)` is true when one more may be added; at the limit it opens the sheet; null = Pro decides, as before. */
export function useFreePhotos() {
  const t = useT();
  const router = useRouter();
  const { data: state, refetch } = useMapState();
  const [open, setOpen] = useState(false);
  const toPaywall = useRef(false);
  const limit = state?.photo_limit ?? 0;
  const allow = async (isPro: boolean): Promise<boolean | null> => {
    let known = state;
    if (!known) {
      if (isPro) return null;
      let timer: ReturnType<typeof setTimeout> | undefined; // still loading, or a weak connection: ask once more
      const late = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), COUNT_WAIT_MS); });
      known = await Promise.race([refetch().then((r) => r.data), late]);
      clearTimeout(timer);
      if (!known) return true; // no answer: save, and the server decides
    }
    if (known.premium || !known.photo_limit) return null;
    if (photosLeft(known) !== 0) return true;
    setOpen(true);
    return false;
  };
  const sheet = (
    <Sheet visible={open} title={t('map.limit.title', { count: limit })} onClose={() => setOpen(false)} onClosed={() => { if (toPaywall.current) { toPaywall.current = false; router.push('/paywall' as Href); } }}>
      <Body muted style={{ textAlign: 'center' }}>{t('map.limit.body')}</Body>
      <Button title={t('map.limit.button')} onPress={() => { toPaywall.current = true; setOpen(false); }} />
      <TextButton title={t('map.notNow')} onPress={() => setOpen(false)} />
    </Sheet>
  );
  return { allow, sheet };
}
