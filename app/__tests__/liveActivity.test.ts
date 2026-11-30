jest.mock('expo-widgets', () => ({ createLiveActivity: jest.fn(() => ({})), addPushToStartTokenListener: jest.fn() }));
jest.mock('@expo/ui/swift-ui', () => ({ Text: 'Text', VStack: 'VStack', HStack: 'HStack', ZStack: 'ZStack', Spacer: 'Spacer', Image: 'Image', ProgressView: 'ProgressView' }));
jest.mock('@expo/ui/swift-ui/modifiers', () => ({ font: jest.fn(), foregroundStyle: jest.fn(), padding: jest.fn(), frame: jest.fn(), background: jest.fn(), clipShape: jest.fn(), tint: jest.fn(), offset: jest.fn() }));
import { visitStatus, visitSurfaceProps } from '../src/lib/delight/plane';
import { decideVisitActivity, inVisitWindow, visitSurfaceShouldEnd } from '../src/widgets/VisitLiveActivity';

const H = 3_600_000;
const now = new Date('2026-11-29T10:00:00Z');
const at = (h: number) => new Date(now.getTime() + h * H);
const none = { startedForMs: null, hasInstance: false };

describe('visit window', () => {
  it('is open within 8h before arrival only', () => {
    expect(inVisitWindow(now, at(2))).toBe(true);
    expect(inVisitWindow(now, at(8))).toBe(true);
    expect(inVisitWindow(now, at(8.01))).toBe(false);
    expect(inVisitWindow(now, at(-0.1))).toBe(false);
    expect(inVisitWindow(now, null)).toBe(false);
  });
  it('ends at arrival + 1h, when cleared, or when far away', () => {
    expect(visitSurfaceShouldEnd(now, at(-1))).toBe(true);
    expect(visitSurfaceShouldEnd(now, at(-0.5))).toBe(false);
    expect(visitSurfaceShouldEnd(now, null)).toBe(true);
    expect(visitSurfaceShouldEnd(now, at(20))).toBe(true);
  });
});

describe('decideVisitActivity', () => {
  it('starts once inside the window', () => {
    expect(decideVisitActivity(now, at(3), none)).toBe('start');
  });
  it('does not start twice for the same visit (dismissed by the user)', () => {
    expect(decideVisitActivity(now, at(3), { startedForMs: at(3).getTime(), hasInstance: false })).toBe('none');
  });
  it('starts again for a changed visit time', () => {
    expect(decideVisitActivity(now, at(3), { startedForMs: at(5).getTime(), hasInstance: false })).toBe('start');
  });
  it('updates an existing instance, also just after landing', () => {
    expect(decideVisitActivity(now, at(3), { startedForMs: at(3).getTime(), hasInstance: true })).toBe('update');
    expect(decideVisitActivity(now, at(-0.5), { startedForMs: at(-0.5).getTime(), hasInstance: true })).toBe('update');
  });
  it('does nothing outside the window with nothing running', () => {
    expect(decideVisitActivity(now, at(12), none)).toBe('none');
    expect(decideVisitActivity(now, null, none)).toBe('none');
  });
  it('ends when past arrival + 1h, cleared, or moved beyond 8h', () => {
    const run = { startedForMs: at(1).getTime(), hasInstance: true };
    expect(decideVisitActivity(now, at(-2), run)).toBe('end');
    expect(decideVisitActivity(now, null, run)).toBe('end');
    expect(decideVisitActivity(now, at(30), run)).toBe('end');
    expect(decideVisitActivity(now, null, { startedForMs: at(1).getTime(), hasInstance: false })).toBe('end');
  });
});

describe('visitStatus', () => {
  it('counts down before arrival', () => {
    expect(visitStatus(now, at(2))).toEqual({ landed: false, short: '2h 0m', line: 'Landing in 2h 0m' });
  });
  it('is landed exactly at arrival', () => {
    expect(visitStatus(now, now)).toEqual({ landed: true, short: 'Landed', line: 'Landed. Enjoy your time together' });
  });
  it('stays landed 30 min after', () => {
    expect(visitStatus(now, at(-0.5)).landed).toBe(true);
  });
  it('is empty with no visit', () => {
    expect(visitStatus(now, null)).toEqual({ landed: false, short: '', line: '' });
  });
});

describe('visitSurfaceProps', () => {
  const start = new Date(now.getTime() - 2 * H);
  it('before arrival has a lands line in 12h or 24h', () => {
    const p = visitSurfaceProps(now, at(2), start, 'Mika', 'Visit day', false);
    expect(p.landed).toBe(false);
    expect(p.landsText).toMatch(/^Lands .* your time$/);
    expect(p.landsText).toMatch(/(am|pm)/);
    expect(p.progress).toBeGreaterThan(0);
    expect(p.progress).toBeLessThanOrEqual(1);
    expect(p.initial).toBe('M');
    expect(visitSurfaceProps(now, at(2), start, 'Mika', 'Visit day', true).landsText).not.toMatch(/(am|pm)/);
  });
  it('landed has no lands line', () => {
    const p = visitSurfaceProps(now, at(-0.5), start, 'mika', 'Visit day', true);
    expect(p.landed).toBe(true);
    expect(p.landsText).toBe('');
    expect(p.initial).toBe('M');
  });
});
