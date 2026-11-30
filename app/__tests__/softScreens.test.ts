import { decideTapTarget, defaultWidgetPlatform, CALL_WINDOW_MS } from '../src/lib/notificationsLogic';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const base = { now: NOW, myId: 'me', proposals: null, letters: null };

describe('notification tap expiry', () => {
  const call = { kind: 'call_proposal', call_id: 'c1', status: 'pending' };
  it('routes a still-open call to Together', () => {
    const at = new Date(NOW + 60_000).toISOString();
    expect(decideTapTarget(call, { ...base, proposals: [{ id: 'c1', at, status: 'pending' }] })).toEqual({ pathname: '/together' });
  });
  it('sends a passed call window to moment-passed with the time', () => {
    const at = new Date(NOW - CALL_WINDOW_MS - 1000).toISOString();
    expect(decideTapTarget(call, { ...base, proposals: [{ id: 'c1', at, status: 'pending' }] })).toEqual({ pathname: '/moment-passed', params: { kind: 'call', detail: at } });
  });
  it('treats a proposal that is gone as passed, and an unchecked one as valid', () => {
    expect(decideTapTarget(call, { ...base, proposals: [] })?.pathname).toBe('/moment-passed');
    expect(decideTapTarget(call, base)).toEqual({ pathname: '/together' });
  });
  it('letter already opened by me goes to moment-passed; unopened opens the letter', () => {
    const d = { kind: 'letter_sent', letter_id: 'l1' };
    const opened = [{ id: 'l1', recipient_id: 'me', opened_at: '2026-11-29T10:00:00Z' }];
    expect(decideTapTarget(d, { ...base, letters: opened })).toEqual({ pathname: '/moment-passed', params: { kind: 'letter' } });
    expect(decideTapTarget(d, { ...base, letters: [{ ...opened[0], opened_at: null }] })).toEqual({ pathname: '/letters/l1' });
    expect(decideTapTarget(d, base)).toEqual({ pathname: '/letters/l1' });
  });
  it('ignores other kinds', () => expect(decideTapTarget({ kind: 'tap' }, base)).toBeNull());
});

describe('add-widget default platform', () => {
  it('follows the phone', () => {
    expect(defaultWidgetPlatform('ios')).toBe('ios');
    expect(defaultWidgetPlatform('android')).toBe('android');
  });
});
