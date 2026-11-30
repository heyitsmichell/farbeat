jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));

import { keysFor, EVENTS } from '../src/sync/realtime';
import { ERROR_COPY, friendlyError } from '../src/lib/errors';
import { bothOnline } from '../src/lib/phase2';
import { derive, deriveOnline, isMerged } from '../src/sync/presence';

test('every contract event maps to at least one query key', () => {
  for (const e of EVENTS) expect(keysFor(e, 'c1').length).toBeGreaterThan(0);
  expect(keysFor('vibe', 'c1')).toEqual([['vibes', 'c1']]);
});

test('prompt_answered also refreshes the partner answers list', () => {
  expect(keysFor('prompt_answered', 'c1')).toContainEqual(['responses']);
});

describe('realtime registry', () => {
  it('registers every v2 event with a key', () => {
    for (const e of ['voice_ready', 'voice_played', 'call_proposal', 'watch_countdown', 'watch_item', 'ritual', 'mission_done', 'doodle'] as const) {
      expect(EVENTS).toContain(e);
      expect(keysFor(e, 'c1').length).toBeGreaterThan(0);
    }
    expect(keysFor('ritual', 'c1')).toContainEqual(['cargo', 'c1']);
  });
  it('has friendly copy for new codes', () => {
    for (const c of ['INVALID_TIME', 'CALL_EXPIRED', 'RITUAL_OPEN', 'WISH_LIMIT', 'INVALID_SVG', 'SWAP_LIMIT']) expect(ERROR_COPY[c]).toBeTruthy();
    expect(friendlyError({ message: 'CALL_EXPIRED' })).toMatch(/passed/);
  });
});

test('both-online needs both present and both sharing', () => {
  expect(bothOnline({ meShare: true, partnerShare: true, partnerPresent: true, mePresent: true })).toBe(true);
  expect(bothOnline({ meShare: false, partnerShare: true, partnerPresent: true, mePresent: true })).toBe(false);
  expect(bothOnline({ meShare: true, partnerShare: false, partnerPresent: true, mePresent: true })).toBe(false);
  expect(bothOnline({ meShare: true, partnerShare: true, partnerPresent: false, mePresent: true })).toBe(false);
  expect(bothOnline({ meShare: true, partnerShare: true, partnerPresent: true, mePresent: false })).toBe(false);
});

test('presence: only sharing metas count as present; hold state unchanged', () => {
  expect(deriveOnline({ me: [{ sharing: true }], them: [{ sharing: true }] }, 'me')).toEqual({ partnerPresent: true, mePresent: true });
  expect(deriveOnline({ me: [{ sharing: true }], them: [{ holding: true }] }, 'me').partnerPresent).toBe(false);
  expect(derive({ me: [{ holding: false }], them: [{ holding: false }] }, 'me', false).partnerOnline).toBe(true);
});

test('realtime maps phase 2 events', () => {
  for (const e of ['felt', 'hug', 'answer_reaction'] as const) { expect(EVENTS).toContain(e); expect(keysFor(e, 'c').length).toBeGreaterThan(0); }
  expect(keysFor('answer_reaction', 'c')).toEqual([['reactions', 'c']]);
});

test('realtime wiring and error copy', () => {
  for (const e of ['touch', 'cargo_earned', 'game_round', 'game_guess'] as const) expect(EVENTS).toContain(e);
  expect(keysFor('cargo_earned', 'c')).toEqual([['cargo', 'c']]);
  expect(keysFor('game_guess', 'c')).toEqual([['game-rounds', 'c']]);
  expect(friendlyError({ message: 'ROUND_OPEN' })).toMatch(/waiting/);
  expect(friendlyError({ message: 'PATTERN_LIMIT' })).toMatch(/twelve/);
});

{ // delight-more
const me = 'u1'; const them = 'u2';
test('presence merge requires both holding (state based)', () => {
  expect(isMerged(true, true)).toBe(true);
  expect(derive({ [me]: [{ holding: true }], [them]: [{ holding: true }] }, me, true).merged).toBe(true);
  expect(derive({ [me]: [{ holding: true }], [them]: [{ holding: false }] }, me, true)).toEqual({ me: true, partner: false, merged: false, partnerOnline: true });
  expect(derive({ [me]: [{ holding: true }] }, me, true).partnerOnline).toBe(false);
});
}
