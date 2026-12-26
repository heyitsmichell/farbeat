const mockCreateWidget = jest.fn();
jest.mock('expo-secure-store', () => ({}));
jest.mock('expo-constants', () => ({ expoConfig: {} }));
jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));
jest.mock('../src/lib/data', () => ({ newId: () => 'id' }));
jest.mock('../modules/couple-widget-actions', () => ({ setWidgetCredentials: jest.fn(), clearWidgetCredentials: jest.fn(), setWidgetsSignedOut: jest.fn(), setDoodleWidget: jest.fn(), setDoodleWidgetLocked: jest.fn() }));
jest.mock('expo-widgets', () => ({ createWidget: (...a: unknown[]) => mockCreateWidget(...a) }));
jest.mock('../src/widgets/CoupleWidgetLayout', () => ({ CoupleWidgetLayout: 'layout' }));
jest.mock('expo-notifications', () => ({}));
jest.mock('../src/widgets/VisitNotification', () => ({ endVisitNotification: jest.fn() }));
jest.mock('../src/widgets/VisitLiveActivity', () => ({ endVisitActivity: jest.fn() }));
jest.mock('../src/lib/togetherApi', () => ({ latestDoodleForMe: jest.fn() }));

import { dayPartLabel, buildWidgetTimeline, type WidgetProps } from '../src/lib/time';
import { shouldRefreshWidgets, kindFromTaskData } from '../src/lib/widgetBackground';
import { planeAsset } from '../src/lib/delight/plane';
import { needsRemint } from '../src/widgets/credentials';

describe('stripNulls', () => {
  it('removes null and undefined but keeps 0, false and empty string', () => {
    const { stripNulls } = require('../src/widgets/CoupleWidget');
    expect(stripNulls({ a: null, b: undefined, c: 0, d: false, e: '', f: 'x' })).toEqual({ c: 0, d: false, e: '', f: 'x' });
  });
});

describe('getCoupleWidget', () => {
  beforeEach(() => { jest.resetModules(); mockCreateWidget.mockReset(); });

  it('returns null without throwing when mockCreateWidget throws, and caches', () => {
    mockCreateWidget.mockImplementation(() => { throw new Error('boom'); });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { getCoupleWidget, refreshCoupleWidget } = require('../src/widgets/CoupleWidget');
    expect(getCoupleWidget()).toBeNull();
    expect(getCoupleWidget()).toBeNull();
    expect(mockCreateWidget).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(() => refreshCoupleWidget({ props: {}, partnerTz: 'UTC', nextVisitAt: null })).not.toThrow();
    warn.mockRestore();
  });

  it('creates once with null-free initial props', () => {
    const w = { updateSnapshot: jest.fn(), updateTimeline: jest.fn() };
    mockCreateWidget.mockReturnValue(w);
    const { getCoupleWidget } = require('../src/widgets/CoupleWidget');
    expect(getCoupleWidget()).toBe(w);
    expect(getCoupleWidget()).toBe(w);
    expect(mockCreateWidget).toHaveBeenCalledTimes(1);
    const initial = mockCreateWidget.mock.calls[0][2];
    expect(Object.values(initial).some((v) => v === null || v === undefined)).toBe(false);
  });
});

describe('widget freshness', () => {
  it('labels day parts in the partner zone', () => {
    const t = new Date('2026-11-27T11:46:00Z');
    expect(dayPartLabel(t, 'UTC')).toBe('morning');
    expect(dayPartLabel(t, 'Asia/Tokyo')).toBe('evening');
  });
  it('filters kinds', () => {
    expect(shouldRefreshWidgets('doodle')).toBe(true);
    expect(shouldRefreshWidgets('letter')).toBe(false);
  });
  it('extracts kind from payloads', () => {
    expect(kindFromTaskData({ notification: { data: { kind: 'doodle' } } })).toBe('doodle');
    expect(kindFromTaskData({ data: { body: '{"kind":"vibe"}' } })).toBe('vibe');
  });
});

test('widget timeline recomputes sky phase and plane step per entry', () => {
  const props = { partnerName: 'A', vibe: null, vibeLabel: '', note: null, partnerTime: '', partnerTzLabel: '', isSleeping: false, countdownDays: null, reunionTitle: null, updatedAtMs: 0, stale: false } as WidgetProps;
  const now = new Date('2026-03-20T00:00:00Z');
  const tl = buildWidgetTimeline(now, props, 'UTC', null, '23:00', '07:00', {
    sky: { lat: 0, lon: 0, condition: 'rain' },
    plane: { startedAt: '2026-03-20T00:00:00Z', visitAt: '2026-03-21T00:00:00Z' },
  });
  expect(tl).toHaveLength(96);
  expect(tl[0].props.skyAsset).toBe('sky-night-rain');
  expect(new Set(tl.map((e) => e.props.skyPhase))).toEqual(new Set(['night', 'dawn', 'day', 'dusk']));
  expect(tl[0].props.planeStep).toBe(0);
  expect(tl[48].props.planeStep).toBe(10);
  expect(tl[95].props.planeStep).toBe(19);
  expect(planeAsset(7)).toBe('plane-07');
});
test('widget token re-mint policy', () => {
  expect(needsRemint(null)).toBe(true);
  expect(needsRemint(Date.now() - 81 * 86_400_000)).toBe(true);
  expect(needsRemint(Date.now() - 10 * 86_400_000)).toBe(false);
});

describe('widgetTheme', () => {
  beforeEach(() => { jest.resetModules(); mockCreateWidget.mockReset(); });

  it('defaults to sky in the initial props', () => {
    mockCreateWidget.mockReturnValue({ updateSnapshot: jest.fn(), updateTimeline: jest.fn() });
    const { getCoupleWidget, emptyWidgetProps } = require('../src/widgets/CoupleWidget');
    getCoupleWidget();
    expect(emptyWidgetProps.widgetTheme).toBe('sky');
    expect(mockCreateWidget.mock.calls[0][2].widgetTheme).toBe('sky');
  });

  it('round-trips the pref and falls back to sky', () => {
    const store = new Map<string, unknown>();
    jest.doMock('../src/lib/mmkv', () => ({ prefs: { getString: (k: string) => store.get(k), getBool: (k: string) => store.get(k), set: (k: string, v: unknown) => { store.set(k, v); }, remove: (k: string) => { store.delete(k); } } }));
    const s = require('../src/theme/appearanceStore');
    expect(s.getWidgetThemePref()).toBe('sky');
    s.setWidgetThemePref('system');
    expect(s.getWidgetThemePref()).toBe('system');
    s.setWidgetThemePref('light');
    expect(s.getWidgetThemePref()).toBe('light');
    s.clearAppearanceLocal();
    expect(s.getWidgetThemePref()).toBe('sky');
  });

  it('sends widgetTheme in the props pushed to the widget', () => {
    const w = { updateSnapshot: jest.fn(), updateTimeline: jest.fn() };
    mockCreateWidget.mockReturnValue(w);
    const { refreshCoupleWidget, emptyWidgetProps } = require('../src/widgets/CoupleWidget');
    refreshCoupleWidget({ props: { ...emptyWidgetProps, widgetTheme: 'light' }, partnerTz: 'UTC', nextVisitAt: null });
    const sent = (w.updateTimeline.mock.calls[0]?.[0] ?? [{ props: w.updateSnapshot.mock.calls[0][0] }]) as { props: { widgetTheme?: string } }[];
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((e) => e.props.widgetTheme === 'light')).toBe(true);
  });
});

describe('doodle widget Pro gate', () => {
  it('forwards the flag to native setDoodleLocked', () => {
    const setDoodleLocked = jest.fn();
    jest.isolateModules(() => {
      jest.unmock('../modules/couple-widget-actions');
      jest.doMock('expo-modules-core', () => ({ requireOptionalNativeModule: () => ({ setDoodleLocked }) }));
      const m = require('../modules/couple-widget-actions');
      m.setDoodleWidgetLocked(true);
      m.setDoodleWidgetLocked(false);
    });
    expect(setDoodleLocked.mock.calls).toEqual([[true], [false]]);
  });

  it('useWidgetSync locks (no doodle write) without Pro, and writes the doodle before unlocking with Pro', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '../src/lib/useWidgetSync.ts'), 'utf8');
    const block = src.slice(src.indexOf('if (!proOn) { setDoodleWidgetLocked(true)'));
    expect(block.slice(0, block.indexOf('return;'))).not.toContain('setDoodleWidget(');
    expect(block.indexOf('setDoodleWidget(')).toBeLessThan(block.indexOf('setDoodleWidgetLocked(false)'));
  });
});

describe('app entry (DUO-08)', () => {
  // A headless start (silent push, app killed) renders no screen, so the task must be defined from the entry file.
  it('loads the widget background task before expo-router', () => {
    const fs = require('fs');
    const path = require('path');
    const root = path.join(__dirname, '..');
    expect(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).main).toBe('index.ts');
    const entry = fs.readFileSync(path.join(root, 'index.ts'), 'utf8');
    const bg = entry.indexOf("import './src/lib/widgetBackground'");
    expect(bg).toBeGreaterThanOrEqual(0);
    expect(bg).toBeLessThan(entry.indexOf("import 'expo-router/entry'"));
  });
});

describe('Lock Screen backgrounds', () => {
  // Without one iOS draws "Please adopt containerBackground API" instead of the widget.
  const read = (p: string) => require('fs').readFileSync(require('path').join(__dirname, '..', p), 'utf8') as string;

  it('Quick Heart circle', () => {
    const src = read('targets/quick-heart/QuickHeartWidget.swift');
    const circle = src.slice(src.indexOf('case .accessoryCircular:'), src.indexOf('default:', src.indexOf('case .accessoryCircular:')));
    expect(circle).toContain('.containerBackground(for: .widget)');
  });

  it('couple widget rectangles', () => {
    const src = read('src/widgets/CoupleWidgetLayout.ios.tsx');
    const rectangles = src.split(/=== 'accessoryRectangular'/).slice(1).map((s) => s.slice(s.indexOf('<VStack'), s.indexOf('<Text')));
    expect(rectangles).toHaveLength(3); // signed out, unpaired (QA-P2-276), paired
    for (const r of rectangles) expect(r).toContain("containerBackground('#00000000', 'widget')");
  });
});

describe('signed-out widgets (R18-05)', () => {
  const mockKv = new Map<string, unknown>();
  beforeEach(() => {
    jest.resetModules();
    mockCreateWidget.mockReset();
    mockKv.clear();
    jest.doMock('../src/lib/mmkv', () => ({
      storage: {
        getString: (k: string) => mockKv.get(k) as string | undefined,
        getBoolean: (k: string) => mockKv.get(k) as boolean | undefined,
        set: (k: string, v: unknown) => { mockKv.set(k, v); },
        remove: (k: string) => mockKv.delete(k),
      },
    }));
    jest.doMock('expo-secure-store', () => ({ deleteItemAsync: jest.fn(async () => {}) }));
    jest.doMock('../modules/couple-widget-actions', () => ({ setWidgetCredentials: jest.fn(), clearWidgetCredentials: jest.fn(), setWidgetsSignedOut: jest.fn() }));
  });
  afterEach(() => { jest.dontMock('../src/lib/mmkv'); jest.dontMock('expo-secure-store'); jest.dontMock('../modules/couple-widget-actions'); });

  const setOs = (os: 'ios' | 'android') => {
    const rn = require('react-native');
    Object.defineProperty(rn.Platform, 'OS', { get: () => os, configurable: true });
  };

  it('signed-out props carry no partner data', () => {
    const { signedOutWidgetProps } = require('../src/widgets/CoupleWidget');
    expect(signedOutWidgetProps.signedOut).toBe(true);
    expect(signedOutWidgetProps.partnerName).toBe('');
    expect(signedOutWidgetProps.countdownDays).toBeNull();
    expect(signedOutWidgetProps.reunionTitle).toBeNull();
    expect(signedOutWidgetProps.todayTaps).toBeUndefined();
  });

  it('iOS: sign out replaces the whole timeline with one signed-out entry and drops the saved snapshot', async () => {
    setOs('ios');
    const w = { updateSnapshot: jest.fn(), updateTimeline: jest.fn() };
    mockCreateWidget.mockReturnValue(w);
    mockKv.set('couple-widget-snapshot', JSON.stringify({ partnerName: 'Sam' }));
    const native = require('../modules/couple-widget-actions');
    const { signOutWidgets } = require('../src/widgets/credentials');
    await signOutWidgets();
    expect(native.setWidgetsSignedOut).toHaveBeenCalledWith(true);
    expect(w.updateTimeline).toHaveBeenCalledTimes(1);
    const entries = w.updateTimeline.mock.calls[0][0];
    expect(entries).toHaveLength(1);
    expect(entries[0].props.signedOut).toBe(true);
    expect(JSON.stringify(entries[0].props)).not.toContain('Sam');
    expect(mockKv.has('couple-widget-snapshot')).toBe(false);
    expect(mockKv.get('widgets-signed-out')).toBe(true);
  });

  it('Android: sign out writes a signed-out snapshot, and a background push then has nothing to redraw', async () => {
    setOs('android');
    const w = { updateSnapshot: jest.fn(), updateTimeline: jest.fn() };
    mockCreateWidget.mockReturnValue(w);
    mockKv.set('couple-widget-snapshot', JSON.stringify({ partnerName: 'Sam' }));
    const { signOutWidgets } = require('../src/widgets/credentials');
    await signOutWidgets();
    expect(w.updateSnapshot).toHaveBeenCalledWith(expect.objectContaining({ signedOut: true, vibeLabel: 'Signed out' }));
    expect(require('../src/lib/coupleSnapshot').lastCoupleSnapshot()).toBeNull();
  });

  it('sign in clears the flag once and shows the neutral card; later sessions do nothing', () => {
    setOs('android');
    const w = { updateSnapshot: jest.fn(), updateTimeline: jest.fn() };
    mockCreateWidget.mockReturnValue(w);
    const native = require('../modules/couple-widget-actions');
    const { widgetsSignedIn } = require('../src/widgets/credentials');
    widgetsSignedIn();
    expect(native.setWidgetsSignedOut).not.toHaveBeenCalled();
    expect(w.updateSnapshot).not.toHaveBeenCalled();
    mockKv.set('widgets-signed-out', true);
    widgetsSignedIn();
    expect(native.setWidgetsSignedOut).toHaveBeenCalledWith(false);
    expect(w.updateSnapshot).toHaveBeenCalledWith(expect.objectContaining({ vibeLabel: 'Pair up to begin' }));
    expect(w.updateSnapshot.mock.calls[0][0].signedOut).toBeUndefined();
    widgetsSignedIn();
    expect(native.setWidgetsSignedOut).toHaveBeenCalledTimes(1);
  });
});
