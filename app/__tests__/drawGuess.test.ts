import { drawGuessScreen, gamePayloadFits, jsonUtf8Length, letterBoxes, pointWithElapsedTime, triesList } from '../src/lib/drawGuess';
import { strokeReplaySchedule, type ReplayStroke } from '../src/lib/strokeReplay';

const stroke = (points: ReplayStroke['points']): ReplayStroke => ({ color: 'rose', width: 8, points });
const phaseGame = (phase: 'pick' | 'draw' | 'guess') => ({
  status: 'open' as const,
  turn_user: 'a',
  state: { phase, drawer: 'a' },
});

describe('Draw & guess screen selection', () => {
  it('selects the drawer and guesser screens for each phase', () => {
    expect(drawGuessScreen(phaseGame('pick'), 'a')).toBe('pick');
    expect(drawGuessScreen(phaseGame('pick'), 'b')).toBe('drawer_waits');
    expect(drawGuessScreen(phaseGame('draw'), 'a')).toBe('drawing');
    expect(drawGuessScreen(phaseGame('draw'), 'b')).toBe('drawer_waits');
    expect(drawGuessScreen(phaseGame('guess'), 'a')).toBe('waiting');
    expect(drawGuessScreen(phaseGame('guess'), 'b')).toBe('guess');
  });

  it('uses the result and removed states independently of the phase', () => {
    expect(drawGuessScreen({ ...phaseGame('guess'), status: 'done' }, 'a')).toBe('done');
    expect(drawGuessScreen({ ...phaseGame('pick'), status: 'cancelled' }, 'a')).toBe('gone');
  });
});

describe('letter boxes and payloads', () => {
  it('fills only the known hint letters', () => {
    expect(letterBoxes(5, 'ca')).toEqual(['c', 'a', '', '', '']);
    expect(letterBoxes(undefined, '')).toEqual([]);
  });

  it('formats tries in their original order', () => {
    expect(triesList(['pen', 'cat', 'sky'])).toBe('pen, cat, sky');
  });

  it('counts UTF-8 bytes for JSON payloads', () => {
    expect(jsonUtf8Length({ text: 'a' })).toBe(13);
    expect(jsonUtf8Length({ text: 'é' })).toBe(14);
    expect(gamePayloadFits({ text: 'small' })).toBe(true);
    expect(gamePayloadFits({ text: 'x'.repeat(262_144) })).toBe(false);
  });

  it('includes jsonb spacing when checking the server payload limit', () => {
    const value = { items: Array.from({ length: 100_000 }, () => 0) };
    expect(JSON.stringify(value)!.length).toBeLessThan(262_144);
    expect(jsonUtf8Length(value)).toBeGreaterThan(262_144);
    expect(gamePayloadFits(value)).toBe(false);
  });

  it('records point times from the first touch', () => {
    const start = 1_000;
    expect(pointWithElapsedTime([0.1, 0.2], start, 1_000)).toEqual([0.1, 0.2, 0]);
    expect(pointWithElapsedTime([0.2, 0.3], start, 1_016)).toEqual([0.2, 0.3, 16]);
    expect(pointWithElapsedTime([0.3, 0.4], start, 1_100)).toEqual([0.3, 0.4, 100]);
  });
});

describe('stroke replay schedule', () => {
  it('keeps supplied point times relative to the start', () => {
    expect(strokeReplaySchedule([stroke([[0, 0, 400], [0.5, 0.5, 432]])])).toEqual([
      { strokeIndex: 0, pointCount: 1, atMs: 0 },
      { strokeIndex: 0, pointCount: 2, atMs: 32 },
    ]);
  });

  it('spaces points without timestamps by 16 ms', () => {
    expect(strokeReplaySchedule([stroke([[0, 0], [0.5, 0.5], [1, 1]])])).toEqual([
      { strokeIndex: 0, pointCount: 1, atMs: 0 },
      { strokeIndex: 0, pointCount: 2, atMs: 16 },
      { strokeIndex: 0, pointCount: 3, atMs: 32 },
    ]);
  });

  it('caps the gap between strokes at 600 ms', () => {
    expect(strokeReplaySchedule([
      stroke([[0, 0, 0]]),
      stroke([[1, 1, 5_000]]),
    ])).toEqual([
      { strokeIndex: 0, pointCount: 1, atMs: 0 },
      { strokeIndex: 1, pointCount: 1, atMs: 600 },
    ]);
  });

  it('scales long replays to at most eight seconds and handles no points', () => {
    const frames = strokeReplaySchedule([stroke([[0, 0, 0], [0.5, 0.5, 16_000]])]);
    expect(frames[frames.length - 1].atMs).toBe(8_000);
    expect(strokeReplaySchedule([])).toEqual([]);
  });
});
