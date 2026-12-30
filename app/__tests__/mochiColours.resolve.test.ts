jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));

// Your Mochi colour: who looks which colour on this phone (CONTRACT-mochi-colours-2026-12-30, section 3).
import { MOCHI_COLOURS, MOCHI_COLOUR_ORDER, MOCHI_ME, MOCHI_THEM, isMochiColourKey, resolveMochiColours } from '../src/theme/tokens';
import { EVENTS, keysFor } from '../src/sync/realtime';
import { distanceJson } from '../src/lib/distanceLogic';

test('six colours, in picker order, no purple', () => {
  expect(MOCHI_COLOUR_ORDER).toEqual(['butter', 'blush', 'sky', 'mint', 'peach', 'cloud']);
  expect(Object.values(MOCHI_COLOURS)).not.toContain('#DCCBFF');
  expect(MOCHI_COLOURS.butter).toBe(MOCHI_ME);
  expect(MOCHI_COLOURS.blush).toBe(MOCHI_THEM);
});

test('nobody picked: the old rule', () => {
  expect(resolveMochiColours(null, null)).toEqual({ me: MOCHI_ME, them: MOCHI_THEM });
});

test('both picked: each their own, matching allowed', () => {
  expect(resolveMochiColours('mint', 'peach')).toEqual({ me: MOCHI_COLOURS.mint, them: MOCHI_COLOURS.peach });
  expect(resolveMochiColours('mint', 'mint')).toEqual({ me: MOCHI_COLOURS.mint, them: MOCHI_COLOURS.mint });
});

test('only I picked: the partner keeps pink, unless I took pink', () => {
  expect(resolveMochiColours('sky', null)).toEqual({ me: MOCHI_COLOURS.sky, them: MOCHI_THEM });
  expect(resolveMochiColours('blush', null)).toEqual({ me: MOCHI_COLOURS.blush, them: MOCHI_ME });
});

test('only the partner picked: I keep yellow, unless they took yellow', () => {
  expect(resolveMochiColours(null, 'cloud')).toEqual({ me: MOCHI_ME, them: MOCHI_COLOURS.cloud });
  expect(resolveMochiColours(null, 'butter')).toEqual({ me: MOCHI_THEM, them: MOCHI_COLOURS.butter });
});

test('unknown keys count as not picked', () => {
  expect(isMochiColourKey('lavender')).toBe(false);
  expect(isMochiColourKey(undefined)).toBe(false);
  expect(resolveMochiColours('lavender', 42)).toEqual({ me: MOCHI_ME, them: MOCHI_THEM });
});

test('profile_changed refreshes the couple and my profile', () => {
  expect(EVENTS).toContain('profile_changed');
  expect(keysFor('profile_changed', 'c')).toEqual([['couple', 'c'], ['my-couple'], ['my-profile']]);
});

test('the distance widget gets both colours only when given', () => {
  expect(JSON.parse(distanceJson('light', [], { me: '#CDEBDB', them: '#FFD3B8' }))).toEqual({ v: 1, look: 'light', entries: [], me: '#CDEBDB', them: '#FFD3B8' });
  expect(JSON.parse(distanceJson('light', []))).toEqual({ v: 1, look: 'light', entries: [] });
});
