import { resolveLook } from '../src/theme/look';
import { BREATH_MS, breathFill, breathPhase, breathWord, clockIn, dimMinutesLeft, dimOpacity, swapsLeft, weekLabel } from '../src/lib/sleepTogether';

describe('resolveLook: pref x system x bedtime', () => {
  test('system follows the OS', () => {
    expect(resolveLook('system', 'light', false)).toBe('light');
    expect(resolveLook('system', 'dark', false)).toBe('dusk');
    expect(resolveLook('system', null, false)).toBe('light');
  });
  test('bedtime turns Light into Dusk (system light or forced light)', () => {
    expect(resolveLook('system', 'light', true)).toBe('dusk');
    expect(resolveLook('light', 'light', true)).toBe('dusk');
    expect(resolveLook('light', 'dark', false)).toBe('light');
  });
  test('forced dark looks win over the OS and bedtime', () => {
    for (const scheme of ['light', 'dark'] as const) for (const bed of [false, true]) {
      expect(resolveLook('dusk', scheme, bed)).toBe('dusk');
      expect(resolveLook('midnight', scheme, bed)).toBe('midnight');
    }
  });
  test('system dark with bedtime stays Dusk', () => expect(resolveLook('system', 'dark', true)).toBe('dusk'));
});

describe('shared breathing', () => {
  test('phase comes only from the clock, so two phones match', () => {
    expect(breathPhase(0)).toBe(0);
    expect(breathPhase(BREATH_MS * 7 + 1000)).toBeCloseTo(0.25);
    expect(breathPhase(1_700_000_001_000)).toBe(breathPhase(1_700_000_001_000 + BREATH_MS * 3));
  });
  test('fill is 0 at the bottom, 1 at the peak, and the word flips at the half', () => {
    expect(breathFill(0)).toBeCloseTo(0);
    expect(breathFill(0.5)).toBeCloseTo(1);
    expect(breathWord(0.2)).toBe('breathe in…');
    expect(breathWord(0.7)).toBe('and out…');
  });
});

describe('dim + labels', () => {
  test('dim fades to 70% over 8 minutes', () => {
    expect(dimOpacity(0)).toBe(0);
    expect(dimOpacity(4 * 60_000)).toBeCloseTo(0.35);
    expect(dimOpacity(60 * 60_000)).toBeCloseTo(0.7);
    expect(dimMinutesLeft(0)).toBe(8);
    expect(dimMinutesLeft(8 * 60_000)).toBe(0);
  });
  test('clockIn and weekLabel', () => {
    expect(clockIn(new Date('2026-11-27T15:48:00Z'), 'Asia/Singapore')).toBe('11:48 pm');
    expect(clockIn(new Date('2026-11-27T15:48:00Z'), 'Europe/Lisbon')).toBe('3:48 pm');
    expect(weekLabel('2026-11-23')).toBe('Week of Nov 23');
  });
  test('swaps left caps at 2', () => { expect(swapsLeft(0)).toBe(2); expect(swapsLeft(2)).toBe(0); expect(swapsLeft(5)).toBe(0); });
});
