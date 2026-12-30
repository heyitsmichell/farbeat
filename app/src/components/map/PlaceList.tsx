// The same places as the map, in words: homes, been, someday, and what still has no place.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useT } from '../../i18n';
import type { City } from '../../lib/cities';
import { distanceText, useDistanceUnit } from '../../lib/distanceUnits';
import { friendlyError } from '../../lib/errors';
import { setMemoryPlace, setVisitCity, useMyPhotos, useRefreshMap } from '../../lib/mapApi';
import { latestMonth, loosePhotos, monthText, nearerHome, pinsOf, type Home, type LoosePhoto, type OpenVisit, type Pin, type World } from '../../lib/mapLogic';
import { showMapToast } from '../../lib/mapStore';
import { dateLabel, memoryPhotoUrls } from '../../lib/memoriesApi';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { Body, Caption, Chip, PressableScale } from '../../ui';
import { InlineError } from '../InlineError';
import { PartnerImage, useCoveredState } from '../SensitiveCover';
import { Mochi } from '../Mochi';
import { CitySheet } from './CitySheet';
import { PinRow, useAddedBy } from './PlaceSheet';
import { useMochiColours } from '../../lib/mochiColours';

export type ListFilter = 'all' | 'been' | 'someday' | 'none';
type Loose = { kind: 'visit'; visit: OpenVisit } | { kind: 'photo'; photo: LoosePhoto };

export function PlaceList({ world, myId, partner, filter, onFilter, chips, onPin }: { world: World; myId: string; partner: string | null; filter: ListFilter; onFilter: (f: ListFilter) => void; chips: boolean; onPin: (pin: Pin) => void }) {
  const { me: mochiMe, them: mochiThem } = useMochiColours();
  const t = useT();
  const { c } = useTheme();
  const router = useRouter();
  const refresh = useRefreshMap();
  const unit = useDistanceUnit();
  const addedBy = useAddedBy(myId, partner);
  const hidden = useCoveredState();
  const [place, setPlace] = useState<Loose | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const show = (f: ListFilter) => !chips || filter === 'all' || filter === f;
  const mine = useMyPhotos(show('none'));
  const pins = pinsOf(world.places);
  const been = pins.filter((p) => p.kind === 'been').sort((a, b) => (latestMonth(b) ?? '').localeCompare(latestMonth(a) ?? ''));
  const someday = pins.filter((p) => p.kind === 'someday');
  const photos = mine.data ? loosePhotos(mine.data, world).slice(0, 60) : [];
  const paths = photos.flatMap((p) => (p.storage_path ? [p.storage_path] : []));
  const urls = useQuery({ queryKey: ['memory-thumbs', paths.join('|')], queryFn: () => memoryPhotoUrls(paths), enabled: paths.length > 0, staleTime: 5 * 60_000 }).data;
  const visits = world.visits_without_city;
  // how far it is from the home that is closer
  const beenLine = (p: Pin) => {
    const near = nearerHome(world, p);
    const km = near ? distanceText(near.km, unit) : '';
    const far = !near ? null : near.whose === 'mine' ? t('map.list.farYou', { km }) : partner ? t('map.list.farName', { km, name: partner }) : t('map.list.farThey', { km });
    return [far, monthText(latestMonth(p))].filter(Boolean).join(' · ') || t('map.place.been');
  };
  const heading = (text: string) => <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 18, color: c.text, marginTop: spacing.sm }}>{text}</Text>;
  const homeRow = (h: Home, who: string, color: string, mineRow: boolean) => (
    <View key={who} accessible={!mineRow} accessibilityLabel={mineRow ? undefined : `${h.label}. ${who}`} style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radii.md, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface }}>
      <Mochi size={28} color={color} still />
      <View style={{ flex: 1 }}><Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{h.label}</Text><Caption>{who}</Caption></View>
      {mineRow ? <ChevronRight size={18} color={c.textMuted} /> : null}
    </View>
  );
  const loose = (key: string, title: string, caption: string, action: string, onPress: () => void, path?: string | null) => (
    <PressableScale key={key} onPress={onPress} accessibilityLabel={hidden.label(path, `${title}. ${caption}. ${action}`, `${title}. ${caption}. ${action}`)}
      style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radii.md, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface }}>
      {path ? <View style={{ width: 44, height: 44, borderRadius: radii.sm, overflow: 'hidden' }}><PartnerImage path={path} url={urls?.[path]} style={{ width: 44, height: 44 }} /></View> : null}
      <View style={{ flex: 1 }}><Text numberOfLines={2} style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{title}</Text><Caption>{caption}</Caption></View>
      <Text style={{ fontFamily: fonts.bold, fontSize: 14, color: c.link, flexShrink: 0, maxWidth: 110, textAlign: 'right' }}>{action}</Text>
    </PressableScale>
  );
  const give = async (city: City) => {
    if (!place || busy) return;
    setBusy(true); setError(null);
    try {
      if (place.kind === 'visit') await setVisitCity(place.visit.id, city);
      else await setMemoryPlace(place.photo.id, city);
      setPlace(null);
      showMapToast({ text: t('map.toast.on', { city: city.label }) });
      await refresh();
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };
  const filters: { key: ListFilter; label: string }[] = [{ key: 'all', label: t('map.list.all') }, { key: 'been', label: t('map.list.been') }, { key: 'someday', label: t('map.list.someday') }, { key: 'none', label: t('map.list.none') }];
  const looseCount = visits.length + photos.length;
  return (
    <View style={{ gap: spacing.sm, paddingBottom: spacing.lg }}>
      {chips ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>{filters.map((f) => <Chip key={f.key} label={f.label} tint={filter === f.key ? 'blush' : undefined} selected={filter === f.key} onPress={() => onFilter(f.key)} />)}</View> : null}
      {(!chips || filter === 'all') && (world.mine || world.theirs) ? (
        <>
          {heading(t('map.list.home'))}
          {world.mine ? <PressableScale onPress={() => router.push('/map/city' as Href)} accessibilityRole="link" accessibilityLabel={`${world.mine.label}. ${t('map.list.you')}`}>{homeRow(world.mine, t('map.list.you'), mochiMe, true)}</PressableScale> : null}
          {world.theirs ? homeRow(world.theirs, partner ?? t('map.list.them'), mochiThem, false) : null}
        </>
      ) : null}
      {show('been') && been.length ? <>{heading(t('map.list.been'))}{been.map((p) => <PinRow key={p.key} pin={p} caption={beenLine(p)} onPress={() => onPin(p)} />)}</> : null}
      {show('someday') && someday.length ? <>{heading(t('map.list.someday'))}{someday.map((p) => <PinRow key={p.key} pin={p} caption={addedBy(p.rows[0])} onPress={() => onPin(p)} />)}</> : null}
      {show('none') && looseCount ? (
        <>
          {heading(t('map.list.none'))}
          {visits.map((v) => loose(v.id, v.place || t('map.list.visitIn', { month: monthText(v.month) ?? '' }), monthText(v.month) ?? '', t('map.list.addCity'), () => { setError(null); setPlace({ kind: 'visit', visit: v }); }))}
          {photos.map((p) => loose(p.id, p.caption || t('map.list.photo'), dateLabel(p.milestone_date ?? p.created_at), t('map.list.addPlace'), () => { setError(null); setPlace({ kind: 'photo', photo: p }); }, p.storage_path))}
        </>
      ) : null}
      {show('none') && mine.isError ? <InlineError message={t('map.status.photosFailed')} busy={mine.isFetching} onRetry={() => void mine.refetch()} /> : null}
      {filter === 'none' && chips && !looseCount && mine.isSuccess ? <Body muted>{t('map.list.noneEmpty')}</Body> : null}
      {(chips && ((filter === 'been' && !been.length) || (filter === 'someday' && !someday.length))) || (filter === 'all' && !pins.length && !looseCount) ? <Body muted>{t('map.list.empty')}</Body> : null}
      {been.length && show('been') ? <Caption style={{ textAlign: 'center', marginTop: spacing.sm }}>{t('map.list.footer', { count: been.length })}</Caption> : null}
      <CitySheet visible={!!place} title={t(place?.kind === 'photo' ? 'map.list.wherePhoto' : 'map.list.whereVisit')} error={error} busy={busy} onPick={(city) => void give(city)} onClose={() => { if (!busy) setPlace(null); }} />
    </View>
  );
}
