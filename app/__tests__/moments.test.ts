jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));

import { DEFAULT_HEART, canSavePattern, cargoPhrase, cargoReason, cleanCustom, countLabel, groupCargo, openRounds, parseCargoEarned, parseTouch, patternToEvents, pressesToPattern, roundLine, roundStatus, shuffle, validateName, validatePattern, type CargoItem, type GameRound } from '../src/lib/moments4b';
import { AckDedupe, applyReaction, buildReactionMap, isReaction, parseFelt, parseHug, parseReaction, pickLastFelt, splitReactions } from '../src/lib/phase2';
import { needsProfileSetup, roundCoord, sanitizeProfilePatch } from '../src/lib/profile';
import { buildDoodleSvg, clampVoiceMs, decimate, deliverLabel, finishStroke, formatDuration, hearsAtLine, MAX_POINTS, MAX_STROKES, nextWake, normalizePoint, parseDoodleStrokes, strokesHit, svgBytes, validateDoodle, voiceLongEnough, type Pt, type Stroke } from '../src/lib/stepD';

{ // moments4b
const pulse = (on: number, off: number) => ({ on_ms: on, off_ms: off });

test('pattern validation mirrors the server', () => {
  expect(validatePattern(DEFAULT_HEART)).toBeNull();
  expect(validatePattern([])).not.toBeNull();
  expect(validatePattern(Array.from({ length: 13 }, () => pulse(100, 100)))).not.toBeNull();
  expect(validatePattern(Array.from({ length: 12 }, () => pulse(100, 100)))).toBeNull();
  expect(validatePattern([pulse(29, 100)])).not.toBeNull();
  expect(validatePattern([pulse(100, 1201)])).not.toBeNull();
  expect(validatePattern([pulse(30, 1200)])).toBeNull();
  // 5 x 1200 = 6000 ok, 6000 + 60 too long
  expect(validatePattern([pulse(1200, 1200), pulse(1200, 1200), pulse(600, 600)])).toBeNull();
  expect(validatePattern([pulse(1200, 1200), pulse(1200, 1200), pulse(600, 660)])).not.toBeNull();
  expect(validatePattern([{ on_ms: 'x', off_ms: 100 }])).not.toBeNull();
});

test('name and save gating', () => {
  expect(validateName('  ')).not.toBeNull();
  expect(validateName('a'.repeat(24))).toBeNull();
  expect(validateName('a'.repeat(25))).not.toBeNull();
  expect(canSavePattern('Hi', 'rose', DEFAULT_HEART)).toBe(true);
  expect(canSavePattern('Hi', 'red', DEFAULT_HEART)).toBe(false);
});

test('tap recording to pattern', () => {
  const p = pressesToPattern([{ down: 1000, up: 1100 }, { down: 1300, up: 1700 }]);
  expect(p).toEqual([pulse(100, 200), pulse(400, 300)]);
  expect(validatePattern(p)).toBeNull();
  // too-short press clamps up, long gap clamps down
  expect(pressesToPattern([{ down: 0, up: 5 }, { down: 9000, up: 9050 }])).toEqual([pulse(30, 1200), pulse(50, 300)]);
  // caps at 12 pulses and always valid
  const many = Array.from({ length: 20 }, (_, i) => ({ down: i * 400, up: i * 400 + 100 }));
  const m = pressesToPattern(many);
  expect(m).toHaveLength(12);
  expect(validatePattern(m)).toBeNull();
  // 6 s cap
  const long = Array.from({ length: 6 }, (_, i) => ({ down: i * 2000, up: i * 2000 + 1000 }));
  const l = pressesToPattern(long);
  expect(l.length).toBeLessThan(6);
  expect(validatePattern(l)).toBeNull();
  expect(pressesToPattern([])).toEqual([]);
});

test('pattern to haptic events', () => {
  expect(patternToEvents(DEFAULT_HEART).map((e) => [e.t_ms, e.dur_ms])).toEqual([[0, 120], [240, 120]]);
});

test('touch and cargo payload parsing', () => {
  const t = parseTouch({ id: 'i', pattern_id: null, name: 'Heart', color: 'blush', pattern: DEFAULT_HEART, sender_id: 's' });
  expect(t?.name).toBe('Heart');
  expect(parseTouch({ id: 'i', name: 'x', pattern: [], sender_id: 's' })).toBeNull();
  expect(parseTouch(null)).toBeNull();
  expect(parseCargoEarned({ id: 'c', kind: 'seashell', reason: 'hold_hands', earned_by: 'u' })?.kind).toBe('seashell');
  expect(parseCargoEarned({ kind: 'x' })).toBeNull();
});

test('cargo grouping and copy', () => {
  const it = (id: string, kind: string, at: string): CargoItem => ({ id, kind, earned_at: at, earned_by: null, reason: 'hearts_10' });
  const g = groupCargo([it('1', 'ribbon', '2026-01-01T00:00:00Z'), it('2', 'seashell', '2026-03-01T00:00:00Z'), it('3', 'ribbon', '2026-02-01T00:00:00Z')]);
  expect(g.map((x) => [x.kind, x.count])).toEqual([['seashell', 1], ['ribbon', 2]]);
  expect(g[1].items[0].id).toBe('3');
  expect(countLabel(3)).toBe('×3');
  expect(countLabel(1)).toBe('');
  expect(cargoPhrase('origami_crane')).toBe('an origami crane');
  expect(cargoPhrase('paper_star')).toBe('a paper star');
  expect(cargoPhrase('mystery')).toBe('something small');
  expect(cargoReason('nope')).toMatch(/along the way/);
  expect(/lost|expired/i.test(['hearts_10', 'prompt_week', 'hold_hands', 'letter_opened', 'visit', null].map((r) => cargoReason(r)).join(' '))).toBe(false);
});

const round = (o: Partial<GameRound>): GameRound => ({ id: 'r', asker_id: 'me', question: 'q', options: ['a', 'b'], asker_choice: null, guess_choice: null, correct: null, created_at: '', guessed_at: null, cancelled_at: null, ...o });

test('round status derivation', () => {
  expect(roundStatus(round({}), 'me')).toBe('waiting');
  expect(roundStatus(round({ asker_id: 'them' }), 'me')).toBe('incoming');
  expect(roundStatus(round({ guessed_at: 't', correct: true }), 'me')).toBe('knew');
  expect(roundStatus(round({ guessed_at: 't', correct: false }), 'me')).toBe('missed');
  expect(roundStatus(round({ cancelled_at: 't' }), 'me')).toBe('cancelled');
  const rs = [round({ id: '1', asker_id: 'them' }), round({ id: '2' }), round({ id: '3', guessed_at: 't', correct: true })];
  const o = openRounds(rs, 'me');
  expect([o.mine?.id, o.theirs?.id]).toEqual(['2', '1']);
  expect(roundLine(round({ asker_id: 'them' }), 'me', 'Mika')).toBe('Mika asked you something');
  expect(roundLine(round({ guessed_at: 't', correct: true, asker_id: 'them' }), 'me', 'Mika')).toBe('You knew it');
});

test('custom question cleaning and shuffle', () => {
  expect(cleanCustom(' Tea? ', ['a ', ' ', 'b'])).toEqual({ ok: true, question: 'Tea?', options: ['a', 'b'] });
  expect(cleanCustom('', ['a', 'b']).ok).toBe(false);
  expect(cleanCustom('q', ['a']).ok).toBe(false);
  expect(cleanCustom('q', ['a', 'b', 'c', 'd', 'e']).ok).toBe(false);
  expect(cleanCustom('q', ['a', 'x'.repeat(61)]).ok).toBe(false);
  expect(shuffle([1, 2, 3, 4, 5], 7)).toEqual(shuffle([1, 2, 3, 4, 5], 7));
  expect([...shuffle([1, 2, 3, 4, 5], 7)].sort()).toEqual([1, 2, 3, 4, 5]);
});

test('roundLine names both choices for a missed guess', () => {
  const r = round({ guessed_at: 't', correct: false, options: ['Tea', 'Coffee'], asker_choice: 0, guess_choice: 1, asker_id: 'me' });
  expect(roundLine(r, 'me', 'Mika')).toBe('Mika guessed “Coffee”. Your answer was “Tea”.');
  expect(roundLine({ ...r, asker_id: 'them' }, 'me', 'Mika')).toBe('You guessed “Coffee”. Mika’s answer was “Tea”.');
});
}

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

describe('voice', () => {
  it('clamps duration to 0..30000 and rejects tiny clips', () => {
    expect(clampVoiceMs(45_000)).toBe(30_000);
    expect(clampVoiceMs(-5)).toBe(0);
    expect(clampVoiceMs(NaN)).toBe(0);
    expect(clampVoiceMs(14_200.4)).toBe(14_200);
    expect(voiceLongEnough(499)).toBe(false);
    expect(voiceLongEnough(500)).toBe(true);
  });
  it('formats m:ss', () => {
    expect(formatDuration(14_000)).toBe('0:14');
    expect(formatDuration(30_000)).toBe('0:30');
    expect(formatDuration(65_000)).toBe('1:05');
  });
  it('labels the delivery time in the recipient zone', () => {
    const now = new Date('2026-11-27T01:30:00Z'); // 01:30 Lisbon (winter, UTC+0)
    const at = new Date('2026-11-27T07:30:00Z');
    expect(deliverLabel(at, now, 'Europe/Lisbon')).toBe('Plays at 7:30 am Lisbon · in 6 h');
    expect(deliverLabel(new Date('2026-11-27T02:00:00Z'), now, 'Europe/Lisbon')).toBe('Plays at 2:00 am Lisbon · in 30 min');
    expect(deliverLabel(now, now, 'Europe/Lisbon')).toContain('· now');
    expect(deliverLabel(at, now, 'UTC')).toBe('Plays at 7:30 am · in 6 h');
  });
  it('says when a queued voice plays (R15-48)', () => {
    const now = new Date('2026-11-27T01:30:00Z');
    const at = new Date('2026-11-27T07:30:00Z');
    expect(hearsAtLine('Mika', at, now, 'Europe/Lisbon')).toBe('Mika hears it at 7:30 am');
    expect(hearsAtLine('Mika', at.toISOString(), now, 'Europe/Lisbon', false, true)).toBe('Mika hears it at 7:30 am Lisbon');
    expect(hearsAtLine('Mika', at, now, 'Europe/Lisbon', true)).toBe('Mika hears it at 07:30');
    expect(hearsAtLine('Mika', now, now, 'Europe/Lisbon')).toBe('Mika can hear it now');
  });
  it('previews the next 7:30 am', () => {
    const next = nextWake(new Date('2026-11-27T01:30:00Z'), 'Europe/Lisbon');
    expect(next.toISOString()).toBe('2026-11-27T07:30:00.000Z');
    expect(nextWake(new Date('2026-11-27T08:00:00Z'), 'Europe/Lisbon').toISOString()).toBe('2026-11-28T07:30:00.000Z');
  });
});

describe('doodle strokes', () => {
  it('normalizes and clamps points to 0..1', () => {
    expect(normalizePoint(160, 80, 320, 320)).toEqual([0.5, 0.25]);
    expect(normalizePoint(-10, 400, 320, 320)).toEqual([0, 1]);
    expect(normalizePoint(1, 1, 0, 0)).toEqual([0, 0]);
  });
  it('decimates dense input under the server limit and keeps endpoints', () => {
    const pts: Pt[] = Array.from({ length: 5000 }, (_, i) => [i / 5000, Math.sin(i / 50) / 2 + 0.5]);
    const out = decimate(pts);
    expect(out.length).toBeLessThanOrEqual(MAX_POINTS);
    expect(out[0]).toEqual(pts[0]);
    expect(out[out.length - 1]).toEqual(pts[pts.length - 1]);
  });
  it('drops near-duplicate points', () => {
    const out = decimate([[0.1, 0.1], [0.1001, 0.1], [0.1002, 0.1], [0.5, 0.5]]);
    expect(out).toEqual([[0.1, 0.1], [0.5, 0.5]]);
  });
  it('turns a tap into a two-point dot and clamps width', () => {
    const s = finishStroke('rose', 99, [[0.5, 0.5]])!;
    expect(s.points).toHaveLength(2);
    expect(s.width).toBe(24);
    expect(finishStroke('rose', 1, [])).toBeNull();
    expect(finishStroke('rose', 1, [[0.2, 0.2], [0.8, 0.8]])!.width).toBe(2);
  });
  it('eraser finds strokes by point or segment proximity', () => {
    const strokes: Stroke[] = [
      { color: 'rose', width: 8, points: [[0.1, 0.1], [0.9, 0.1]] },
      { color: 'sky', width: 8, points: [[0.1, 0.9], [0.9, 0.9]] },
    ];
    expect(strokesHit(strokes, 0.5, 0.11)).toEqual([0]); // mid-segment, no vertex nearby
    expect(strokesHit(strokes, 0.5, 0.5)).toEqual([]);
  });
});

describe('doodle validation mirrors send_doodle', () => {
  const ok: Stroke = { color: 'mint', width: 8, points: [[0, 0], [1, 1]] };
  it('accepts a normal doodle and builds the exact top-level shape', () => {
    const svg = buildDoodleSvg([ok]);
    expect(Object.keys(svg).sort()).toEqual(['fills', 'strokes']);
    expect(validateDoodle(svg)).toBeNull();
  });
  it('rejects empty, too many strokes, bad width/coords/colour/points', () => {
    expect(validateDoodle(buildDoodleSvg([]))).toBe('EMPTY');
    expect(validateDoodle(buildDoodleSvg(Array(MAX_STROKES + 1).fill(ok)))).toBe('TOO_MANY_STROKES');
    expect(validateDoodle(buildDoodleSvg(Array(MAX_STROKES).fill(ok)))).toBeNull();
    expect(validateDoodle(buildDoodleSvg([{ ...ok, width: 1 }]))).toBe('BAD_WIDTH');
    expect(validateDoodle(buildDoodleSvg([{ ...ok, width: 25 }]))).toBe('BAD_WIDTH');
    expect(validateDoodle(buildDoodleSvg([{ ...ok, points: [[1.2, 0]] }]))).toBe('BAD_COORD');
    expect(validateDoodle(buildDoodleSvg([{ ...ok, points: [] }]))).toBe('BAD_POINTS');
    expect(validateDoodle(buildDoodleSvg([{ ...ok, points: Array(MAX_POINTS + 1).fill([0.5, 0.5]) }]))).toBe('BAD_POINTS');
    expect(validateDoodle(buildDoodleSvg([{ ...ok, color: 'cocoa' as never }]))).toBe('BAD_COLOR');
  });
  it('worst legal doodle stays under the 600000 byte limit', () => {
    const worst: Stroke = { color: 'butter', width: 24, points: Array(MAX_POINTS).fill([0.123, 0.456]) };
    const svg = buildDoodleSvg(Array(MAX_STROKES).fill(worst));
    expect(svgBytes(svg)).toBeGreaterThan(600_000); // the theoretical max exceeds the byte cap, so the client check matters
    expect(validateDoodle(svg)).toBe('TOO_BIG');
    expect(svgBytes(buildDoodleSvg(Array(100).fill({ ...worst, points: worst.points.slice(0, 200) })))).toBeLessThan(600_000);
  });
  it('parses server jsonb defensively', () => {
    expect(parseDoodleStrokes(null)).toEqual([]);
    expect(parseDoodleStrokes({ strokes: [{ color: 'rose', width: 4, points: [[0, 0], 'x', [0.5, 0.5]] }, { color: 'nope', width: 4, points: [[0, 0]] }] })).toEqual([
      { color: 'rose', width: 4, points: [[0, 0], [0.5, 0.5]] },
    ]);
  });
});
