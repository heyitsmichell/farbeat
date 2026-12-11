jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));
jest.mock('../src/lib/mmkv', () => ({ prefs: { getString: jest.fn(), set: jest.fn(), getBool: jest.fn(), remove: jest.fn() }, storage: {} }));
import { buildGameSections, checkLadderStep, finishedGameRowText, gameRowText, notEnoughHistoryTotal, rememberPickChips, tallyLine, type GameRow } from '../src/lib/games';
import { decideTapTarget } from '../src/lib/notificationsLogic';
import { keysFor, qk } from '../src/sync/realtime';

const base: GameRow = { id: 'g1', couple_id: 'c1', kind: 'draw_guess', status: 'open', turn_user: 'a', state: { phase: 'pick', drawer: 'a', misses: 0, hint: '' }, result: null, created_by: 'a', ladder_day: null, created_at: '2026-12-01', finished_at: null };

describe('Play together helpers', () => {
  it('builds your turn and waiting sections and row copy', () => {
    const waiting = { ...base, id: 'g2', turn_user: 'b', state: { ...base.state, phase: 'guess' as const, drawer: 'a' } };
    expect(buildGameSections([base, waiting], 'a', new Set(), null)).toEqual({ yourTurn: [base], waiting: [waiting] });
    expect(gameRowText(base, 'a', { subject: 'They', object: 'them' })).toEqual({ key: 'games.rowPick' });
    expect(gameRowText(waiting, 'b', { subject: 'They', object: 'them' })).toEqual({ key: 'games.rowGuess', params: { name: 'They' } });
    const ladderWaiting = { ...base, id: 'ladder:2026-12-11', kind: 'ladder' as const, turn_user: null };
    expect(gameRowText(ladderWaiting, 'a', { subject: 'They', object: 'them' }, 4)).toEqual({ key: 'games.waitingLadder', params: { count: 4, name: 'They' } });
  });

  it('checks ladder steps by exactly one letter', () => {
    expect(checkLadderStep('cold', 'cord')).toBe(true);
    expect(checkLadderStep('cold', 'warm')).toBe(false);
    expect(checkLadderStep('cold', 'colder')).toBe(false);
  });

  it('builds finished game row copy with safe fallbacks', () => {
    expect(finishedGameRowText({ ...base, status: 'done', result: { word: 'cloud', guesses: 3 } })).toEqual({ key: 'games.finishedGuess', params: { word: 'cloud', count: 3 } });
    expect(finishedGameRowText({ ...base, status: 'done', result: { word: 'cloud', guesses: null, gave_up: true } })).toEqual({ key: 'games.finishedGaveUp', params: { word: 'cloud' } });
    expect(finishedGameRowText({ ...base, status: 'done', result: {} })).toEqual({ key: 'games.finishedGeneric' });
    expect(finishedGameRowText({ ...base, kind: 'remember', status: 'done', result: { both_right: 4 } })).toEqual({ key: 'games.finishedRemember', params: { count: 4 } });
    expect(finishedGameRowText({ ...base, kind: 'remember', status: 'done', result: { both_right: 0 } })).toEqual({ key: 'games.rememberedNone', suffix: { key: 'games.scoreOfFive', params: { count: 0 } } });
    expect(finishedGameRowText({ ...base, kind: 'ladder', status: 'done', result: { num: 12 } })).toEqual({ key: 'games.finishedLadder', params: { num: 12 } });
  });

  it('builds Remember us? pick chips from completed picks only', () => {
    const result = { correct: [1, 2], picks: { a: [1, 0], b: [0, 2] } };
    expect(rememberPickChips(result, 'a', 'Mika', 0)).toEqual([
      expect.objectContaining({ who: 'you', correct: true, label: { key: 'games.pickYouRight' }, accessibilityLabel: { key: 'games.youRemembered' } }),
      expect.objectContaining({ who: 'partner', correct: false, label: { key: 'games.pickPartnerWrong', params: { name: 'Mika' } }, accessibilityLabel: { key: 'games.partnerMissed', params: { name: 'Mika' } } }),
    ]);
    expect(rememberPickChips({ correct: [1] }, 'a', 'Mika', 0)).toEqual([]);
  });

  it('formats the monthly tally, hides it, and uses they when unnamed', () => {
    const t = { month: '2026-12', team_draws: 3, ladder_wins: { a: 2, b: 1 }, ladder_ties: 0 };
    expect(tallyLine(t, 'a', 'b', 'they', false)).toEqual({ key: 'games.tally', params: { score: 3, mine: 2, partner: 'they', theirs: 1 } });
    expect(tallyLine(t, 'a', 'b', 'they', true)).toBeNull();
  });

  it('routes game notifications to their game', () => {
    expect(decideTapTarget({ kind: 'game', game_id: 'abc' }, { now: 0, myId: 'a', proposals: null, letters: null })).toEqual({ pathname: '/games/abc' });
  });

  it.each(['game_started', 'game_move', 'game_done'] as const)('invalidates game data for %s', (event) => {
    const keys = keysFor(event, 'c1', event === 'game_started' ? { id: 'g1' } : { game_id: 'g1' });
    expect(keys).toContainEqual(qk.games('c1'));
    expect(keys).toContainEqual(qk.game('c1', 'g1'));
    expect(keys).toContainEqual(qk.gameMoves('c1', 'g1'));
    expect(keys).toContainEqual(qk.gameTally('c1'));
    expect(keys).toContainEqual(qk.ladderToday('c1'));
  });

  it('sums NOT_ENOUGH_HISTORY detail counts', () => {
    expect(notEnoughHistoryTotal('{"songs":2,"memories":1,"letters":0,"doodles":2}')).toBe(5);
  });
});
