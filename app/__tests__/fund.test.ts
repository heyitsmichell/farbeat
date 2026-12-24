import { fundArcPoint, fundArcPath } from '../src/lib/fundArc';
import { drawnPlaneT, P0, P3, splitArc } from '../src/lib/visitArc';
import { canUndoFundEntry, fundEditChanges, fundEntryDate, fundEntryLine, fundTargetValid, fundTileText, isDroppedConnection, landedAsSent, landedEntry, newestOwnEntry, planNeedsFresh, reachedState, retryDroppedConnection } from '../src/lib/fundLogic';
import type { FundView } from '../src/lib/fundApi';

const entry = (over: Partial<FundView['entries'][number]> = {}): FundView['entries'][number] => ({ id: 'entry-a', user_id: 'me', created_at: '2026-12-23T05:00:00Z', note: 'Skipped taxis', amount_minor: 1234, can_undo: true, ...over });

describe('visit fund', () => {
  test('formats local entry dates and only shows amounts when allowed', () => {
    // Local dates, so Today and Yesterday hold in every time zone.
    const now = new Date(2026, 11, 24, 8);
    const yesterday = new Date(2026, 11, 23, 2).toISOString();
    expect(fundEntryDate(new Date(2026, 11, 24, 2).toISOString(), now)).toBe('Today');
    expect(fundEntryDate(yesterday, now)).toBe('Yesterday');
    expect(fundEntryDate(new Date(2025, 10, 28, 2).toISOString(), now)).toMatch(/2025/);
    expect(fundEntryLine(entry({ created_at: yesterday }), 'me', 'Sam', 'SGD', true, now)).toBe('You · Yesterday');
    expect(fundEntryLine(entry({ created_at: yesterday, user_id: 'them' }), 'me', 'Sam', 'SGD', false, now)).toBe('Sam · S$12.34 · Yesterday');
  });
  test('undo uses the server eligibility and tolerates a slightly slow device clock', () => {
    expect(canUndoFundEntry(entry(), Date.parse('2026-12-24T04:59:00Z'))).toBe(true);
    expect(canUndoFundEntry(entry(), Date.parse('2026-12-24T05:00:00Z'))).toBe(false);
    expect(canUndoFundEntry(entry(), Date.parse('2026-12-23T04:59:00Z'))).toBe(true);
    const newest = newestOwnEntry([entry({ id: 'older' }), entry({ id: 'newer', created_at: '2026-12-24T01:00:00Z' }), entry({ id: 'other', user_id: 'them', created_at: '2026-12-24T02:00:00Z' })], 'me');
    expect(newest?.id).toBe('newer');
  });
  test('recognizes an entry that landed after a lost response', () => {
    const view: FundView = { fund: null, entries: [entry()] };
    expect(landedEntry(view, 'entry-a')).toBe(true); expect(landedEntry(view, 'entry-b')).toBe(false);
  });
  test('tells a first try that landed with other content from the one just sent', () => {
    const view: FundView = { fund: null, entries: [entry()] };
    expect(landedAsSent(view, 'entry-a', 1234, 'Skipped taxis')).toBe(true);
    expect(landedAsSent(view, 'entry-a', 2000, 'Skipped taxis')).toBe(false);
    expect(landedAsSent(view, 'entry-a', 1234, null)).toBe(false);
    expect(landedAsSent(view, 'entry-b', 1234, 'Skipped taxis')).toBe(false);
    expect(landedAsSent({ fund: null, entries: [entry({ amount_minor: null, note: null })] }, 'entry-a', 2000, null)).toBe(true);
  });
  test('retries one dropped connection but not server errors or repeated failures', async () => {
    const wait = jest.fn(async () => {}); const call = jest.fn().mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValue('ok');
    await expect(retryDroppedConnection(call, wait)).resolves.toBe('ok'); expect(call).toHaveBeenCalledTimes(2); expect(wait).toHaveBeenCalledWith(600);
    const server = jest.fn().mockRejectedValue({ code: 'P0001', message: 'RATE_LIMITED' }); await expect(retryDroppedConnection(server, wait)).rejects.toMatchObject({ code: 'P0001' }); expect(server).toHaveBeenCalledTimes(1);
    const twice = jest.fn().mockRejectedValue(new TypeError('Failed to fetch')); await expect(retryDroppedConnection(twice, wait)).rejects.toBeInstanceOf(TypeError); expect(twice).toHaveBeenCalledTimes(2);
    const aborted = jest.fn().mockRejectedValueOnce(new Error('AbortError: request timed out')).mockResolvedValue('ok');
    await expect(retryDroppedConnection(aborted, wait)).resolves.toBe('ok'); expect(aborted).toHaveBeenCalledTimes(2);
    expect(isDroppedConnection({ message: 'RATE_LIMITED' })).toBe(false);
  });
  test('uses the reached panel state from fresh visit data', () => {
    expect(reachedState(null, false)).toBe('not-loaded'); expect(reachedState(null, true)).toBe('plan');
    expect(reachedState({ status: 'thinking', arrive_at: '2027-01-01', leave_at: null }, true, Date.parse('2026-12-24'))).toBe('book');
    expect(reachedState({ status: 'booked', arrive_at: '2027-01-01', leave_at: null }, true, Date.parse('2026-12-24'))).toBe('see-visit');
    expect(reachedState({ status: 'thinking', arrive_at: '2026-12-01', leave_at: null }, true, Date.parse('2026-12-24'))).toBe('plan');
    expect(planNeedsFresh({ arrive_at: '2026-12-01' }, false, Date.parse('2026-12-24'))).toBe(true);
    expect(planNeedsFresh({ arrive_at: '2027-01-01' }, false, Date.parse('2026-12-24'))).toBe(false);
  });
  test('shows a safe fund tile fallback', () => {
    expect(fundTileText(null, false)).toBe('Start saving together'); expect(fundTileText(null, true)).toBe('Open');
    expect(fundTileText({ percent: 65 }, false)).toBe('65% saved'); expect(fundTileText({ percent: 100 }, false)).toBe('You made it');
  });
  test('edit sends only changed fields and includes a new target with currency changes', () => {
    const original = { title: 'Trip', targetMinor: 120000, currency: 'SGD', percentOnly: false };
    expect(fundEditChanges(original, original, false)).toEqual({ title: null, targetMinor: null, currency: null, percentOnly: null });
    expect(fundEditChanges({ ...original, title: 'New title' }, original, false)).toEqual({ title: 'New title', targetMinor: null, currency: null, percentOnly: null });
    expect(fundEditChanges({ ...original, currency: 'USD' }, original, false)).toEqual({ title: null, targetMinor: 120000, currency: 'USD', percentOnly: null });
    expect(fundEditChanges({ ...original, targetMinor: null, percentOnly: false }, { ...original, targetMinor: null, percentOnly: true }, false).targetMinor).toBeNull();
    expect(fundTargetValid({ isSetup: true, target: '', parsed: null, canKeepHiddenTarget: true, needsTarget: true })).toBe(false);
      expect(fundTargetValid({ isSetup: true, target: '100', parsed: 100, canKeepHiddenTarget: true, needsTarget: true })).toBe(true);
    expect(fundTargetValid({ isSetup: true, target: 'bad', parsed: null, canKeepHiddenTarget: true, needsTarget: true })).toBe(false);
    expect(fundTargetValid({ isSetup: false, target: '', parsed: null, canKeepHiddenTarget: true, needsTarget: false })).toBe(true);
    expect(fundTargetValid({ isSetup: false, target: '', parsed: null, canKeepHiddenTarget: true, needsTarget: true })).toBe(false);
  });
  test('fund arc includes both endpoints without changing the Trip arc', () => {
    expect(fundArcPoint(0)).toEqual([28,121]); expect(fundArcPoint(100)).toEqual([226,121]); expect(fundArcPath()).toContain('C94 44 160 44');
    expect(drawnPlaneT(0)).toBe(0.08); expect(drawnPlaneT(1)).toBeCloseTo(0.92); expect(splitArc(1).at).toEqual(P3); expect(P0).toEqual([66,78]);
  });
});
