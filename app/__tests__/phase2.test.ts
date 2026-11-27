jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
import {
  AckDedupe, applyReaction, bothOnline, buildReactionMap, isReaction, parseFelt, parseHug, parseReaction, pickLastFelt, splitReactions,
} from '../src/lib/phase2';
import { needsProfileSetup, roundCoord, sanitizeProfilePatch } from '../src/lib/profile';
import { friendlyError } from '../src/lib/errors';
import { keysFor, EVENTS } from '../src/sync/realtime';
import { derive, deriveOnline } from '../src/sync/presence';

test('reaction validation', () => {
  expect(['heart', 'laugh', 'hug', 'wow', 'fire'].every(isReaction)).toBe(true);
  expect(isReaction('sad')).toBe(false);
  expect(isReaction(null)).toBe(false);
});

test('broadcast parsing', () => {
  expect(parseFelt({ kind: 'tap', id: 'a', sender_id: 's', recipient_id: 'r', felt_at: 't' })).toEqual({ kind: 'tap', id: 'a', senderId: 's', recipientId: 'r', feltAt: 't' });
  expect(parseFelt({ kind: 'vibe', id: 'a', sender_id: 's', recipient_id: 'r', felt_at: 't' })).toBeNull();
  expect(parseFelt(null)).toBeNull();
  expect(parseHug({ sender_id: 's', client_id: 'c' })).toEqual({ senderId: 's', clientId: 'c' });
  expect(parseHug({ sender_id: 's' })).toBeNull();
  expect(parseReaction({ couple_prompt_id: 'p', answer_id: 'a', reactor_id: 'u', reaction: null })?.reaction).toBeNull();
  expect(parseReaction({ couple_prompt_id: 'p', answer_id: 'a', reactor_id: 'u', reaction: 'fire' })?.reaction).toBe('fire');
  expect(parseReaction({ couple_prompt_id: 'p', answer_id: 'a', reactor_id: 'u', reaction: 'bad' })).toBeNull();
});

test('ack dedupe: once per id, retry after forget', () => {
  const d = new AckDedupe();
  expect(d.claim('tap', '1')).toBe(true);
  expect(d.claim('tap', '1')).toBe(false);
  expect(d.claim('heartbeat', '1')).toBe(true);
  d.forget('tap', '1');
  expect(d.claim('tap', '1')).toBe(true);
});

test('reaction map apply / clear / split is immutable', () => {
  const m0 = {};
  const m1 = applyReaction(m0, 'a1', 'me', 'heart');
  expect(m0).toEqual({});
  const m2 = applyReaction(m1, 'a1', 'me', 'fire');
  expect(splitReactions(m2, 'a1', 'me')).toEqual({ mine: 'fire', theirs: null });
  const m3 = applyReaction(m2, 'a1', 'them', 'laugh');
  expect(splitReactions(m3, 'a1', 'me')).toEqual({ mine: 'fire', theirs: 'laugh' });
  expect(applyReaction(applyReaction(m3, 'a1', 'me', null), 'a1', 'them', null)).toEqual({});
  expect(buildReactionMap([{ response_id: 'a', reactor_id: 'u', reaction: 'wow' }, { response_id: 'a', reactor_id: 'v', reaction: 'x' }])).toEqual({ a: { u: 'wow' } });
});

test('pickLastFelt keeps newest', () => {
  const a = { kind: 'tap' as const, id: '1', feltAt: '2026-01-01T00:00:00Z' };
  const b = { kind: 'heartbeat' as const, id: '2', feltAt: '2026-01-02T00:00:00Z' };
  expect(pickLastFelt(a, b)).toBe(b);
  expect(pickLastFelt(b, a)).toBe(b);
  expect(pickLastFelt(null, a)).toBe(a);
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

test('friendly errors for new codes', () => {
  expect(friendlyError(new Error('NOT_REVEALED'))).toMatch(/Answer the question/);
  expect(friendlyError({ message: 'CANNOT_REACT_OWN' })).toMatch(/own answer/);
  expect(friendlyError('NOT_PAIRED')).toMatch(/paired/);
  expect(friendlyError('RATE_LIMITED')).toMatch(/Too many/);
});

test('realtime maps phase 2 events', () => {
  for (const e of ['felt', 'hug', 'answer_reaction'] as const) { expect(EVENTS).toContain(e); expect(keysFor(e, 'c').length).toBeGreaterThan(0); }
  expect(keysFor('answer_reaction', 'c')).toEqual([['reactions', 'c']]);
});

test('profile helpers', () => {
  expect(needsProfileSetup(null)).toBe(true);
  expect(needsProfileSetup({ display_name: '  ' })).toBe(true);
  expect(needsProfileSetup({ display_name: null })).toBe(true);
  expect(needsProfileSetup({ display_name: 'Mika' })).toBe(false);
  expect(roundCoord(52.3719)).toBe(52.4);
  expect(sanitizeProfilePatch({ display_name: ' Mika ', weather_lat: 52.3719, weather_lon: 4.8952, sleep_start: '22:30:00', sleep_end: '25:00' }))
    .toEqual({ display_name: 'Mika', weather_lat: 52.4, weather_lon: 4.9, sleep_start: '22:30' });
  expect(sanitizeProfilePatch({ weather_lat: null, weather_lon: 999 })).toEqual({ weather_lat: null });
});
