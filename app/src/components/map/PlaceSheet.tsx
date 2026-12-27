// What a tap on the map or the list opens: one city with its times, notes and photos, or the few cities that share a spot.
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import { ChevronRight, Star } from 'lucide-react-native';
import { useT } from '../../i18n';
import { friendlyError } from '../../lib/errors';
import { removePlace, usePlacePhotos, useRefreshMap } from '../../lib/mapApi';
import { showMapToast } from '../../lib/mapStore';
import { latestMonth, monthText, type Home, type Pin, type PlaceRow } from '../../lib/mapLogic';
import { memoryPhotoUrls } from '../../lib/memoriesApi';
import { useTheme } from '../../theme/useTheme';
import { fonts, radii, spacing } from '../../theme/tokens';
import { Body, Button, Caption, PressableScale } from '../../ui';
import { HeartIcon } from '../icons';
import { PartnerImage, useCoveredState } from '../SensitiveCover';
import { Sheet } from '../visit/Sheet';
import { TextButton } from './Bits';

const withCity = (pathname: string, city: Home): Href => ({ pathname, params: { id: String(city.city_id), label: city.label, region: city.region ?? '', lat: String(city.lat), lon: String(city.lon) } }) as unknown as Href;
export const addHref = (city: Home): Href => withCity('/map/add', city);
const editHref = (id: string, kind?: 'been'): Href => ({ pathname: '/map/edit', params: { id, ...(kind ? { kind } : {}) } }) as unknown as Href;

export function useAddedBy(myId: string, partner: string | null) {
  const t = useT();
  return (p: PlaceRow) => (!p.created_by ? null : p.created_by === myId ? t('map.place.byYou') : partner ? t('map.place.by', { name: partner }) : t('map.place.byThem'));
}

export function PlaceSheet({ pins, myId, partner, onClose }: { pins: Pin[] | null; myId: string; partner: string | null; onClose: () => void }) {
  const t = useT();
  const router = useRouter();
  const refresh = useRefreshMap();
  const addedBy = useAddedBy(myId, partner);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // iOS can only open the next page once the sheet is gone
  const next = useRef<Href | null>(null);
  const pin = pins?.length === 1 ? pins[0] : pins?.find((p) => p.key === chosen) ?? null;
  const go = (to: Href) => { if (busy) return; next.current = to; onClose(); };
  const closed = () => {
    setChosen(null); setError(null);
    const to = next.current;
    next.current = null;
    if (to) router.push(to);
  };
  const takeOff = async (p: Pin) => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await removePlace(p.rows[0].id, true);
      onClose();
      showMapToast({ text: t('map.toast.off', { city: p.label }), undo: { placeId: p.rows[0].id, city: p.label } });
      await refresh();
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet visible={!!pins?.length} title={pin?.label ?? t('map.sheet.groupTitle')} onClose={onClose} onClosed={closed}>
      {!pin ? pins?.map((p) => <PinRow key={p.key} pin={p} caption={p.kind === 'been' ? monthText(latestMonth(p)) : t('map.place.someday')} onPress={() => setChosen(p.key)} />) : (
        <>
          {pin.region ? <Body muted style={{ textAlign: 'center' }}>{pin.region}</Body> : null}
          {pin.rows.map((row) => <Time key={row.id} row={row} by={addedBy(row)} disabled={busy} onEdit={pin.rows.length > 1 ? () => go(editHref(row.id)) : undefined} />)}
          <Photos ids={pin.rows.map((r) => r.id)} city={pin.label} onOpen={(id) => go(`/memories/${id}` as Href)} />
          {error ? <Text accessibilityRole="alert"><Body>{error}</Body></Text> : null}
          <View>
            {pin.kind === 'been' ? <Button title={t('map.sheet.again')} variant="ghost" onPress={() => go(addHref(pin))} disabled={busy} /> : (
              <>
                <Button title={t('map.sheet.plan')} onPress={() => go(withCity('/visit/plan', pin))} disabled={busy} />
                <Button title={t('map.sheet.went')} variant="ghost" onPress={() => go(editHref(pin.rows[0].id, 'been'))} disabled={busy} />
              </>
            )}
            {pin.rows.length === 1 ? <TextButton title={t('map.sheet.edit')} onPress={() => go(editHref(pin.rows[0].id))} disabled={busy} /> : null}
            <TextButton title={t('map.sheet.off')} onPress={() => void takeOff(pin)} disabled={busy} />
          </View>
        </>
      )}
      <TextButton title={t('map.close')} onPress={onClose} />
    </Sheet>
  );
}

function Time({ row, by, disabled, onEdit }: { row: PlaceRow; by: string | null; disabled: boolean; onEdit?: () => void }) {
  const t = useT();
  const { c } = useTheme();
  const line = row.kind === 'been' ? monthText(row.month) ?? t('map.sheet.anytime') : by ? t('map.sheet.somedayBy', { by }) : t('map.place.someday');
  return (
    <View style={{ gap: spacing.xs, padding: spacing.md, borderRadius: radii.md, backgroundColor: c.surfaceAlt }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <Text style={{ flex: 1, fontFamily: fonts.bold, fontSize: 15, color: c.text }}>{line}</Text>
        {onEdit ? <TextButton title={t('map.place.editTitle')} onPress={onEdit} disabled={disabled} /> : null}
      </View>
      {row.note ? <Body>{row.note}</Body> : null}
      {row.kind === 'been' && by ? <Caption>{by}</Caption> : null}
    </View>
  );
}

function Photos({ ids, city, onOpen }: { ids: string[]; city: string; onOpen: (id: string) => void }) {
  const t = useT();
  const { c } = useTheme();
  const hidden = useCoveredState();
  const photos = usePlacePhotos(ids).data ?? [];
  const paths = photos.flatMap((p) => (p.storage_path ? [p.storage_path] : []));
  const urls = useQuery({ queryKey: ['memory-thumbs', paths.join('|')], queryFn: () => memoryPhotoUrls(paths), enabled: paths.length > 0, staleTime: 5 * 60_000 }).data;
  if (!photos.length) return null;
  return (
    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
      {photos.map((p) => (
        <PressableScale key={p.id} onPress={() => onOpen(p.id)} accessibilityLabel={hidden.label(p.storage_path, p.caption || t('map.sheet.photo', { city }), p.caption)} containerStyle={{ flex: 1, maxWidth: 120 }}
          style={{ aspectRatio: 1, borderRadius: radii.md, overflow: 'hidden', backgroundColor: c.glow }}>
          {p.storage_path ? <PartnerImage path={p.storage_path} url={urls?.[p.storage_path]} resizeMode="cover" style={{ width: '100%', height: '100%' }} /> : null}
        </PressableScale>
      ))}
    </View>
  );
}

/** A city as a row: heart or star, name, one line under it. */
export function PinRow({ pin, caption, onPress }: { pin: Pin; caption: string | null; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityLabel={caption ? `${pin.label}. ${caption}` : pin.label}
      style={{ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radii.md, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface }}>
      {pin.kind === 'been' ? <HeartIcon size={20} color={c.primary} fill={c.primary} /> : <Star size={20} color="#7A5A1E" fill="#FFE7A8" />}
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: fonts.bold, fontSize: 16, color: c.text }}>{pin.label}</Text>
        {caption ? <Caption>{caption}</Caption> : null}
      </View>
      <ChevronRight size={18} color={c.textMuted} />
    </PressableScale>
  );
}
