jest.mock('../src/lib/supabase', () => ({ supabase: {} }));
import {
  DEFAULT_HEART, canSavePattern, cargoPhrase, cargoReason, cleanCustom, countLabel, groupCargo, openRounds, parseCargoEarned, parseTouch,
  patternToEvents, pressesToPattern, roundLine, roundStatus, shuffle, validateName, validatePattern, type CargoItem, type GameRound,
} from '../src/lib/moments4b';
import { keysFor, EVENTS } from '../src/sync/realtime';
import { friendlyError } from '../src/lib/errors';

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

test('realtime wiring and error copy', () => {
  for (const e of ['touch', 'cargo_earned', 'game_round', 'game_guess'] as const) expect(EVENTS).toContain(e);
  expect(keysFor('cargo_earned', 'c')).toEqual([['cargo', 'c']]);
  expect(keysFor('game_guess', 'c')).toEqual([['game-rounds', 'c']]);
  expect(friendlyError({ message: 'ROUND_OPEN' })).toMatch(/waiting/);
  expect(friendlyError({ message: 'PATTERN_LIMIT' })).toMatch(/twelve/);
});

test('roundLine names both choices for a missed guess', () => {
  const r = round({ guessed_at: 't', correct: false, options: ['Tea', 'Coffee'], asker_choice: 0, guess_choice: 1, asker_id: 'me' });
  expect(roundLine(r, 'me', 'Mika')).toBe('Mika guessed “Coffee”. Your answer was “Tea”.');
  expect(roundLine({ ...r, asker_id: 'them' }, 'me', 'Mika')).toBe('You guessed “Coffee”. Mika’s answer was “Tea”.');
});
