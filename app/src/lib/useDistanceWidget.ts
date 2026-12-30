// Keeps the distance widget's list of pictures up to date (docs/CONTRACT-distance-widget, section 5).
// Runs inside AppProvider, above the auth and couple contexts, so it shares the query keys and functions of the
// screens instead of their hooks (those come back empty up there).
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useUses24h } from './clockFormat';
import type { Couple, Profile } from './data';
import { buildEntries, distanceJson, nextMemory, type DistanceInput, type TripMemory } from './distanceLogic';
import { useDistanceUnit, type DistanceUnit } from './distanceUnits';
import { fetchMapState, fetchWorldSaved, savedWorld } from './mapApi';
import { kmBetween, type World } from './mapLogic';
import { savedTrip, saveTrip } from './mapStore';
import { getVisit, type VisitData } from './visitApi';
import { travelerOf, zoneFor } from './visitLogic';
import { qk } from '../sync/realtime';
import { useLookPref } from '../theme/appearanceStore';
import { setDistanceWidget } from '../../modules/couple-widget-actions';
import { fetchMyProfile } from './profile';
import { resolveMochiColours } from '../theme/tokens';

type Pair = { couple: Couple; partner: Profile | null };
export type DistanceSources = {
  now: number; deviceTz: string; use24: boolean; unit: DistanceUnit;
  userId: string; partner: Profile | null;
  /** `undefined` = never answered. */
  visit: VisitData | undefined;
  /** When the server last answered get_visit. */
  visitAt: number;
  mapOn: boolean | undefined;
  world: World | undefined;
  memory: TripMemory | null;
};

const ms = (iso: string | null | undefined): number | null => {
  const at = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(at) ? null : at;
};

/** Server data as the widget's input. null = not enough real answers: leave the list on the phone alone. */
export function distanceInput(s: DistanceSources): DistanceInput | null {
  const { visit: data, mapOn, userId } = s;
  if (!data || mapOn === undefined || (mapOn && !s.world)) return null;
  const world = mapOn ? s.world! : null;
  const mine = world?.mine ?? null;
  const theirs = world?.theirs ?? null; // hidden: the server leaves it out

  const v = data.visit;
  let visit: DistanceInput['visit'] = null;
  if (v) {
    const who = travelerOf(v.traveler_id, userId);
    const departs = v.departs ?? {}; // a server without 0058 sends none: no set-off
    const partnerId = s.partner?.id ?? Object.keys(departs).find((id) => id !== userId);
    const zones = { mine: s.deviceTz, theirs: s.partner?.timezone || s.deviceTz };
    const trip = world?.trip?.visit_id === v.id ? world.trip : null;
    visit = {
      id: v.id, arriveAt: Date.parse(v.arrive_at), leaveAt: ms(v.leave_at), who,
      setOff: { me: ms(departs[userId]), partner: ms(partnerId ? departs[partnerId] : null) },
      place: trip?.label || v.place_label || null,
      placeTz: v.place_tz || zoneFor(who, zones),
    };
  }
  const last = data.last_visit;
  return {
    now: s.now, deviceTz: s.deviceTz, use24: s.use24, unit: s.unit,
    partner: s.partner?.display_name ?? null,
    mapOn,
    mine: mine && { label: mine.label, cityId: mine.city_id },
    theirs: theirs && { label: theirs.label, cityId: theirs.city_id },
    km: mine && theirs ? kmBetween(mine, theirs) : null,
    visit,
    lastLeaveAt: ms(last?.leave_at),
    lastWho: last ? travelerOf(last.traveler_id, userId) : null,
    planAt: s.visitAt,
    memory: s.memory,
  };
}

export function useDistanceWidget(pair: Pair | null | undefined, userId: string | undefined) {
  const qc = useQueryClient();
  const uid = userId ?? '';
  const cid = pair && userId ? pair.couple.id : '';
  const partner = pair?.partner ?? null;
  const use24 = useUses24h();
  const unit = useDistanceUnit();
  const look = useLookPref();
  const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const [fg, setFg] = useState(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') setFg((n) => n + 1); });
    return () => sub.remove();
  }, []);

  // Same keys and functions as useVisit, useMapState and useWorld: one cache, one request.
  const visit = useQuery({ queryKey: qk.visit(cid), queryFn: getVisit, enabled: !!cid, networkMode: 'always', retry: 1 });
  // Same key and function as useMyProfile: my Mochi colour for the two pictures.
  const me = useQuery({ queryKey: ['my-profile', uid], queryFn: () => fetchMyProfile(uid), enabled: !!uid });
  const colours = resolveMochiColours(me.data?.mochi_colour, partner?.mochi_colour);
  const state = useQuery({ queryKey: qk.mapState(cid), queryFn: fetchMapState, enabled: !!cid, retry: 1, staleTime: 5 * 60_000 });
  const mapOn = state.data ? state.data.enabled === true : undefined;
  const world = useQuery({
    queryKey: qk.map(cid), queryFn: () => fetchWorldSaved(uid, cid), enabled: mapOn === true && !!cid, retry: 1,
    networkMode: 'always', initialData: () => savedWorld(uid, cid), initialDataUpdatedAt: 0,
  });

  useEffect(() => {
    if (!cid) return;
    // Wait for my own profile while it is loading, or the widget gets the default colours for a moment (offline or a
    // failed load still writes, with the default pair, so the distance keeps updating).
    if (me.isPending && me.fetchStatus === 'fetching') return;
    // A query that was still running must not write after sign-out or unpairing: both empty this entry.
    const still = qc.getQueryData<Pair | null>(['my-couple', uid]);
    if (still?.couple.id !== cid || still.couple.status !== 'active') return;
    try {
      const input = distanceInput({
        now: Date.now(), deviceTz, use24, unit, userId: uid, partner,
        visit: visit.data, visitAt: visit.dataUpdatedAt, mapOn, world: world.data, memory: savedTrip(uid),
      });
      if (!input) return;
      const json = distanceJson(look, buildEntries(input), colours);
      saveTrip(uid, nextMemory(input));
      // Handed over every time: the phone can lose its copy unnoticed, and the native side ignores an identical text.
      setDistanceWidget(json);
    } catch (e) {
      console.warn('[distance widget]', e); // the old list stays
    }
  }, [qc, uid, cid, partner?.id, partner?.display_name, partner?.timezone, colours.me, colours.them, me.isPending, me.fetchStatus, visit.data, visit.dataUpdatedAt, mapOn, world.data, use24, unit, look, deviceTz, fg]);
}
