// The distance widget's wiring: server data to input (pure), and when the hook writes.
import { createElement as h } from 'react';
import { AppState } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { distanceInput, useDistanceWidget, type DistanceSources } from '../src/lib/useDistanceWidget';
import { kmBetween, widgetSteps, type World } from '../src/lib/mapLogic';
import type { Visit, VisitData } from '../src/lib/visitApi';
import { forgetMaps, markWidgetStepsSeen, saveTrip, savedTrip, widgetStepsSeen } from '../src/lib/mapStore';

const mockRpc = jest.fn();
const mockStore = new Map<string, string | boolean>();
const mockSet = jest.fn();
jest.mock('../modules/couple-widget-actions', () => ({ setDistanceWidget: (j: string) => mockSet(j) }));
jest.mock('../src/lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
jest.mock('../src/lib/mmkv', () => {
  const storage = { getString: (k: string) => mockStore.get(k), getBoolean: (k: string) => mockStore.get(k), set: (k: string, v: string) => { mockStore.set(k, v); }, remove: (k: string) => { mockStore.delete(k); }, getAllKeys: () => [...mockStore.keys()] };
  return { storage, prefs: { getString: storage.getString, getBool: storage.getBoolean, set: storage.set, remove: storage.remove } };
});
jest.mock('../src/lib/AppProvider', () => ({ useAuth: () => ({ session: null }), useMyCouple: () => ({ data: null }) }));

const HOUR = 3_600_000;
const SIN = { city_id: 1, label: 'Singapore', region: null, lat: 1.3, lon: 103.9 };
const LIS = { city_id: 2, label: 'Lisbon', region: 'Portugal', lat: 38.7, lon: -9.1 };
const world: World = { mine: { ...SIN, hidden: false, weather: false }, theirs: LIS, places: [], trip: null, visits_without_city: [] };
const visit: Visit = {
  id: 'v1', couple_id: 'c1', arrive_at: '2026-12-24T10:40:00.000Z', leave_at: null, traveler_id: 'them',
  title: null, place_label: 'Home', place_tz: null, travel_note: null, status: 'booked', created_by: 'me',
  created_at: '', updated_at: '', finished_at: null, departs: { them: '2026-12-23T18:40:00.000Z' },
};
const data: VisitData = { visit, items: [], days: [], last_visit: null, soft_landing_until: null };
const partner = { id: 'them', display_name: 'Mika', timezone: 'Europe/Lisbon', sleep_start: null, sleep_end: null };
const sources: DistanceSources = {
  now: Date.parse('2026-12-12T04:00:00Z'), deviceTz: 'Asia/Singapore', use24: false, unit: 'km', userId: 'me', partner,
  visit: data, visitAt: 5, mapOn: true, world, memory: null,
};

describe('server data to the widget input', () => {
  it('takes who travels, the set-off by user id, the place and the cities', () => {
    const i = distanceInput(sources)!;
    expect(i.visit).toEqual({ id: 'v1', arriveAt: Date.parse(visit.arrive_at), leaveAt: null, who: 'partner', setOff: { me: null, partner: Date.parse('2026-12-23T18:40:00Z') }, place: 'Home', placeTz: 'Asia/Singapore' });
    expect(i).toMatchObject({ partner: 'Mika', mine: { label: 'Singapore', cityId: 1 }, theirs: { label: 'Lisbon', cityId: 2 }, km: kmBetween(SIN, LIS), planAt: 5, lastLeaveAt: null, lastWho: null });
  });
  it('knows me and both, an older server, the trip label and the place zone', () => {
    const mine = distanceInput({ ...sources, visit: { ...data, visit: { ...visit, traveler_id: 'me', departs: undefined } } })!;
    expect(mine.visit).toMatchObject({ who: 'me', setOff: { me: null, partner: null }, placeTz: 'Europe/Lisbon' });
    const both = distanceInput({
      ...sources, partner: null, world: { ...world, trip: { visit_id: 'v1', place: 'x', under_way: false, place_id: null, city_id: 3, label: 'Rome', region: null, lat: 0, lon: 0 } },
      visit: { ...data, visit: { ...visit, traveler_id: null, place_tz: 'Europe/Rome', departs: { me: '2026-12-24T01:00:00.000Z', them: '2026-12-24T02:00:00.000Z' } } },
    })!;
    expect(both.visit).toMatchObject({ who: 'both', place: 'Rome', placeTz: 'Europe/Rome', setOff: { me: Date.parse('2026-12-24T01:00:00Z'), partner: Date.parse('2026-12-24T02:00:00Z') } });
  });
  it('reads the last visit, a hidden city and the switched-off map', () => {
    const last = { ...visit, traveler_id: 'me', leave_at: '2026-12-01T00:00:00Z', status: 'done' as const };
    const i = distanceInput({ ...sources, visit: { ...data, visit: null, last_visit: last }, world: { ...world, theirs: null } })!;
    expect(i).toMatchObject({ visit: null, theirs: null, km: null, lastLeaveAt: Date.parse(last.leave_at), lastWho: 'me' });
    expect(distanceInput({ ...sources, mapOn: false })).toMatchObject({ mapOn: false, mine: null, theirs: null, km: null });
  });
  it('says nothing until there are real answers', () => {
    expect(distanceInput({ ...sources, visit: undefined })).toBeNull();
    expect(distanceInput({ ...sources, mapOn: undefined })).toBeNull();
    expect(distanceInput({ ...sources, world: undefined })).toBeNull();
    expect(distanceInput({ ...sources, mapOn: false, world: undefined })).not.toBeNull();
  });
});

describe('the steps to add it by hand', () => {
  it('drops the button step on Android without pinning', () => {
    expect(widgetSteps(false, true)).toEqual(['distance.androidStep1', 'distance.androidStep2', 'distance.androidStep3']);
    expect(widgetSteps(false, false)).toEqual(['distance.androidStep2', 'distance.androidStep3']);
    expect(widgetSteps(true, false)).toHaveLength(4);
  });
});

describe('what stays on the phone', () => {
  beforeEach(() => mockStore.clear());
  it('goes with sign-out and unpairing, not with a newer world', () => {
    saveTrip('me', { visitId: 'v1', arriveAt: 2, firstArriveAt: 2, setOff: { me: null, partner: 1 }, hold: null });
    markWidgetStepsSeen('me');
    forgetMaps('map:world:me:c1');
    expect(savedTrip('me')?.visitId).toBe('v1');
    expect(widgetStepsSeen('me')).toBe(true);
    forgetMaps();
    expect(mockStore.size).toBe(0);
  });
});

describe('the hook', () => {
  const pair = { couple: { id: 'c1', status: 'active' }, partner } as never;
  let client: QueryClient;
  let tree: ReactTestRenderer;
  function Probe({ p, uid }: { p: never | null; uid?: string }) { useDistanceWidget(p, uid); return null; }
  const el = (p: never | null, uid?: string) => h(QueryClientProvider, { client }, h(Probe, { p, uid }));
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  const server = (answers: Record<string, unknown>) => mockRpc.mockImplementation(async (name: string) => (name in answers ? { data: answers[name], error: null } : { data: null, error: new Error('offline') }));
  const all = { get_visit: data, get_map_state: { enabled: true }, get_our_world: world };

  beforeEach(() => {
    mockStore.clear(); mockRpc.mockReset(); mockSet.mockReset();
    client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 1, gcTime: Infinity } } });
    client.setQueryData(['my-couple', 'me'], pair);
  });
  afterEach(async () => { await act(async () => { tree.unmount(); }); client.clear(); });

  it('hands the list over again at every foreground, but not on a plain redraw', async () => {
    const listen = AppState.addEventListener as jest.Mock;
    listen.mockClear();
    server(all);
    await act(async () => { tree = create(el(pair, 'me')); });
    await settle();
    expect(mockSet).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mockSet.mock.calls[0][0])).toMatchObject({ v: 1, look: 'system' });
    await act(async () => { tree.update(el(pair, 'me')); });
    expect(mockSet).toHaveBeenCalledTimes(1);
    await act(async () => { listen.mock.calls.forEach(([, f]) => f('active')); });
    expect(mockSet).toHaveBeenCalledTimes(2);
  });
  it('keeps quiet while the world has never been answered, and uses a saved one', async () => {
    server({ get_visit: data, get_map_state: { enabled: true } });
    await act(async () => { tree = create(el(pair, 'me')); });
    await settle();
    expect(mockSet).not.toHaveBeenCalled();
    await act(async () => { tree.unmount(); });
    client.clear();
    client.setQueryData(['my-couple', 'me'], pair);
    mockStore.set('map:world:me:c1', JSON.stringify(world));
    await act(async () => { tree = create(el(pair, 'me')); });
    await settle();
    expect(mockSet).toHaveBeenCalledTimes(1);
  });
  it('writes nothing for an answer that lands after sign-out', async () => {
    let answer: (v: unknown) => void = () => {};
    server({ get_map_state: { enabled: false } });
    const rest = mockRpc.getMockImplementation()!;
    mockRpc.mockImplementation((n: string) => (n === 'get_visit' ? new Promise((r) => { answer = r; }) : rest(n)));
    await act(async () => { tree = create(el(pair, 'me')); });
    await settle();
    // Signed out, but the screen has not been drawn again yet.
    client.removeQueries({ queryKey: ['my-couple'] });
    await act(async () => { answer({ data, error: null }); });
    await settle();
    expect(mockSet).not.toHaveBeenCalled();
    expect(mockStore.size).toBe(0);
  });
});
