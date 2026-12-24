import { skyPhase, skyPhaseByClock, skyAsset, solarElevation, planeProgress, planeStep, normalizeHeartbeat, todayTapCount, localDayKey, nextTapCount } from '../src/lib/delight';
import { detailView, defaultUnlockParts, recipientRow, sendLabel, unlockFromParts, validateUnlockParts, letterState, parseUnlockDate, unlockHint } from '../src/lib/delight/letters';

{ // delight
const d = (s: string) => new Date(s);

describe('skyPhaseByClock (partner without a city)', () => {
  test.each([[0, 'night'], [359, 'night'], [360, 'dawn'], [420, 'day'], [1079, 'day'], [1080, 'dusk'], [1140, 'night'], [1275, 'night']])('%i minutes is %s', (m, phase) => {
    expect(skyPhaseByClock(m as number)).toBe(phase);
  });
});

describe('skyPhase', () => {
  test('Tromso polar day (June): midnight sun never goes below the horizon', () => {
    expect(skyPhase(69.65, 18.96, d('2026-06-21T10:00:00Z'))).toBe('day');
    const mid = d('2026-06-21T22:30:00Z'); // ~local solar midnight
    expect(solarElevation(69.65, 18.96, mid)).toBeGreaterThan(0);
    expect(skyPhase(69.65, 18.96, mid)).not.toBe('night'); // low sun: twilight band, never night
  });
  test('Tromso polar night (Dec): night at midnight, only twilight at noon', () => {
    expect(skyPhase(69.65, 18.96, d('2026-12-21T22:30:00Z'))).toBe('night');
    const noon = d('2026-12-21T10:30:00Z');
    expect(solarElevation(69.65, 18.96, noon)).toBeLessThan(0);
    expect(skyPhase(69.65, 18.96, noon)).not.toBe('day');
  });
  test('equator at equinox: noon day, midnight night, ~6am dawn, ~6pm dusk', () => {
    expect(skyPhase(0, 0, d('2026-03-20T12:00:00Z'))).toBe('day');
    expect(skyPhase(0, 0, d('2026-03-20T00:00:00Z'))).toBe('night');
    expect(skyPhase(0, 0, d('2026-03-20T06:00:00Z'))).toBe('dawn');
    expect(skyPhase(0, 0, d('2026-03-20T18:00:00Z'))).toBe('dusk');
  });
  test('DST boundary: phase depends on the instant, not the wall clock', () => {
    // New York spring forward 2026-03-08 07:00Z. Sunrise ~10:30Z; 1 h either side of the shift is night.
    expect(skyPhase(40.71, -74.0, d('2026-03-08T06:59:00Z'))).toBe('night');
    expect(skyPhase(40.71, -74.0, d('2026-03-08T07:01:00Z'))).toBe('night');
    expect(skyPhase(40.71, -74.0, d('2026-03-08T17:00:00Z'))).toBe('day');
  });
  test('dawn only while rising', () => {
    expect(skyPhase(51.5, 0, d('2026-09-22T05:30:00Z'))).toBe('dawn');
    expect(skyPhase(51.5, 0, d('2026-09-22T18:00:00Z'))).toBe('dusk');
  });
  test('skyAsset maps and falls back', () => {
    expect(skyAsset('dusk', 'rain')).toBe('sky-dusk-rain');
    expect(skyAsset('day', 'meteor')).toBe('sky-day-clear');
    expect(skyAsset('night', null)).toBe('sky-night-clear');
  });
});

describe('planeProgress', () => {
  const s = d('2026-01-01T00:00:00Z');
  const v = d('2026-01-11T00:00:00Z');
  test('clamps and steps', () => {
    expect(planeProgress(s, v, d('2025-12-01T00:00:00Z'))).toBe(0);
    expect(planeProgress(s, v, d('2026-02-01T00:00:00Z'))).toBe(1);
    expect(planeProgress(s, v, d('2026-01-06T00:00:00Z'))).toBeCloseTo(0.5);
    expect(planeStep(0.5)).toBe(10);
    expect(planeStep(0.999)).toBe(19);
    expect(planeStep(1)).toBe(20);
    expect(planeStep(0)).toBe(0);
    expect(planeStep(-3)).toBe(0);
  });
  test('no visit / invalid span', () => {
    expect(planeProgress(s, null, new Date())).toBe(0);
    expect(planeProgress(v, s, d('2025-01-01T00:00:00Z'))).toBe(0);
  });
  test('changed visit date restarts from the new countdown_started_at', () => {
    const now = d('2026-01-06T00:00:00Z');
    expect(planeProgress(s, v, now)).toBeCloseTo(0.5);
    const newVisit = d('2026-01-21T00:00:00Z');
    expect(planeProgress(now, newVisit, now)).toBe(0);
    expect(planeProgress(s, newVisit, now)).toBeCloseTo(0.25);
  });
});

describe('normalizeHeartbeat', () => {
  test('caps at 32 events and 10 s, rebases, clamps', () => {
    const taps = Array.from({ length: 50 }, (_, i) => ({ t_ms: 5000 + i * 100, dur_ms: 9999, intensity: 3 }));
    const out = normalizeHeartbeat(taps);
    expect(out.length).toBe(32);
    expect(out[0].t_ms).toBe(0);
    expect(out[0].dur_ms).toBe(500);
    expect(out[0].intensity).toBe(1);
    const slow = normalizeHeartbeat([{ t_ms: 0 }, { t_ms: 9000 }, { t_ms: 10_001 }, { t_ms: 20_000 }]);
    expect(slow.map((e) => e.t_ms)).toEqual([0, 9000]);
    expect(normalizeHeartbeat([])).toEqual([]);
  });
  test('sorts and ignores junk', () => {
    const out = normalizeHeartbeat([{ t_ms: 300 }, { t_ms: NaN }, { t_ms: 100 }]);
    expect(out.map((e) => e.t_ms)).toEqual([0, 200]);
  });
});

describe('tap counts', () => {
  test('resets at the sender local midnight', () => {
    const now = d('2026-03-01T14:30:00Z'); // 23:30 Tokyo Mar 1
    const taps = ['2026-03-01T14:00:00Z', '2026-03-01T01:00:00Z', '2026-03-01T15:10:00Z' /* Mar 2 Tokyo */];
    expect(todayTapCount(taps, 'Asia/Tokyo', now)).toBe(2);
    expect(localDayKey(now, 'Asia/Tokyo')).toBe('2026-03-01');
  });
  test('nextTapCount', () => {
    expect(nextTapCount(3)).toBe(4);
    expect(nextTapCount(3, 7)).toBe(7);
  });
});
}

{ // delight-more
const me = 'u1'; const them = 'u2';
const base = { author_id: them, recipient_id: me, unlock_at: null as string | null, opened_at: null as string | null };
test('letter states', () => {
  const now = new Date('2026-05-01T12:00:00Z');
  expect(letterState({ ...base, author_id: me, recipient_id: them, unlock_type: 'date' }, me, now)).toBe('mine');
  expect(letterState({ ...base, unlock_type: 'feeling' }, me, now)).toBe('ready');
  expect(letterState({ ...base, unlock_type: 'date', unlock_at: '2026-06-01T00:00:00Z' }, me, now)).toBe('sealed');
  expect(letterState({ ...base, unlock_type: 'date', unlock_at: '2026-04-01T00:00:00Z' }, me, now)).toBe('ready');
  expect(letterState({ ...base, unlock_type: 'reunion' }, me, now)).toBe('sealed');
  expect(letterState({ ...base, unlock_type: 'reunion', opened_at: '2026-04-01T00:00:00Z' }, me, now)).toBe('opened');
  expect(unlockHint({ ...base, unlock_type: 'date', unlock_at: '2026-05-04T12:00:00Z' }, now)).toBe('Opens in 3 days');
});
test('compose date validation', () => {
  const now = new Date(2026, 4, 1, 9, 0, 0);
  expect(defaultUnlockParts(now)).toEqual({ y: 2026, m: 5, d: 8 });
  expect(validateUnlockParts({ y: 2026, m: 5, d: 1 }, now)).not.toBeNull(); // today
  expect(validateUnlockParts({ y: 2026, m: 4, d: 30 }, now)).not.toBeNull(); // past
  expect(validateUnlockParts({ y: 2026, m: 5, d: 2 }, now)).toBeNull();
  expect(validateUnlockParts({ y: 2031, m: 5, d: 1 }, now)).toBeNull(); // exactly 5 years
  expect(validateUnlockParts({ y: 2031, m: 5, d: 2 }, now)).not.toBeNull();
  expect(unlockFromParts({ y: 2026, m: 12, d: 24 }, now)?.getHours()).toBe(12);
  expect(unlockFromParts({ y: 2026, m: 5, d: 1 }, now)).toBeNull();
  expect(sendLabel('feeling')).toBe('Send');
  expect(sendLabel('date')).toBe('Seal and send');
  expect(sendLabel('reunion')).toBe('Seal and send');
});
test('list row state and hint text', () => {
  const now = new Date('2026-05-01T12:00:00Z');
  const sealed = recipientRow({ ...base, unlock_type: 'date', unlock_at: '2026-05-04T12:00:00Z' }, me, 'Mika', now);
  expect(sealed).toMatchObject({ sealed: true, canOpen: false, line: 'From Mika · opens in 3 days' });
  expect(sealed.sheet).toBe('This one opens on 4 May 2026. Mika sealed it just for that day.');
  const reunion = recipientRow({ ...base, unlock_type: 'reunion' }, me, 'Mika', now);
  expect(reunion).toMatchObject({ sealed: true, line: 'From Mika · opens together', sheet: "This one opens when you're together." });
  expect(recipientRow({ ...base, unlock_type: 'date', unlock_at: '2026-04-01T00:00:00Z' }, me, 'Mika', now)).toMatchObject({ sealed: false, canOpen: true });
});
test('reveal decision', () => {
  const now = new Date('2026-05-01T12:00:00Z');
  expect(detailView({ ...base, unlock_type: 'date', unlock_at: '2026-04-01T00:00:00Z' }, me, now)).toBe('reveal');
  expect(detailView({ ...base, unlock_type: 'date', unlock_at: '2026-06-01T00:00:00Z' }, me, now)).toBe('sealed');
  expect(detailView({ ...base, unlock_type: 'date', unlock_at: '2026-04-01T00:00:00Z', opened_at: '2026-04-02T00:00:00Z' }, me, now)).toBe('letter');
  expect(detailView({ ...base, author_id: me, recipient_id: them, unlock_type: 'date' }, me, now)).toBe('letter');
  expect(detailView({ ...base, unlock_type: 'reunion' }, me, now)).toBe('reveal');
});
test('parseUnlockDate validates', () => {
  const now = new Date('2026-05-01T12:00:00Z');
  expect(parseUnlockDate('2026-12-25', now)).not.toBeNull();
  expect(parseUnlockDate('2026-02-30', now)).toBeNull();
  expect(parseUnlockDate('2025-01-01', now)).toBeNull();
  expect(parseUnlockDate('soon', now)).toBeNull();
});
}
