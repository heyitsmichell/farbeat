jest.mock('../src/lib/supabase', () => require('./helpers/emptySupabase'));
jest.mock('../src/lib/mmkv', () => ({ prefs: { getString: jest.fn(), set: jest.fn(), getBool: jest.fn(), remove: jest.fn() }, storage: {} }));
jest.mock('../src/lib/AppProvider', () => ({ useMyCouple: () => ({ data: { couple: { id: 'c1' } } }), useAuth: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('../src/lib/gamesHooks', () => ({ useGameActions: () => ({ move: jest.fn(), keepHuntPhoto: jest.fn() }) }));
jest.mock('../src/components/SensitiveCover', () => ({ SensitiveCover: () => null }));
jest.mock('../src/theme/useTheme', () => ({ useTheme: () => ({ c: { text: '#222', warning: '#900', primary: '#c25', border: '#ddd', surface: '#fff', surfaceAlt: '#fafafa' } }) }));
jest.mock('../src/i18n', () => { const actual = jest.requireActual('../src/i18n'); return { ...actual, useT: () => actual.t }; });
jest.mock('../src/ui', () => {
  const React = require('react');
  const { Text } = require('react-native');
  const label = ({ children }: { children: React.ReactNode }) => React.createElement(Text, null, children);
  return { Body: label, H1: label, Button: ({ title }: { title: string }) => React.createElement(Text, null, title) };
});
import React, { createElement } from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { buildGameSections, closeExpiredHunt, checkLadderStep, finishedGameRowText, finishedGameTimeText, forfeitCardsForGame, gameRowText, notEnoughHistoryTotal, rememberPickChips, rememberPromptKey, tallyLine, type GameRow, translatedGameNameKey, isCheckingMoves, isHuntPromptTooShort, oneLine } from '../src/lib/games';
import { StoryBook } from '../src/components/games/StoryBook';
import { HuntGame } from '../src/components/games/HuntGame';
import { decideTapTarget } from '../src/lib/notificationsLogic';
import { keysFor, qk } from '../src/sync/realtime';
import { t } from '../src/i18n';

const base: GameRow = { id: 'g1', couple_id: 'c1', kind: 'draw_guess', status: 'open', turn_user: 'a', state: { phase: 'pick', drawer: 'a', misses: 0, hint: '' }, result: null, created_by: 'a', ladder_day: null, created_at: '2026-12-01', finished_at: null };

describe('Play together helpers', () => {
  it('shows hunt photo actions only to the person whose turn it is', () => {
    const props = {
      game: { id: 'hunt1', status: 'open', turn_user: 'me', state: { prompt: 'Find something blue', deadline: '2026-12-11T12:00:00Z' }, result: null },
      myId: 'me', partnerName: 'Sam', wide: false, onBack: jest.fn(),
    };
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(React.createElement(HuntGame, props)); });
    const myTurnText = tree.root.findAllByType(Text).map((node) => String(node.props.children)).join(' ');
    expect(myTurnText).toContain(t('games.takePhoto'));
    expect(myTurnText).toContain(t('games.pickPhoto'));
    expect(myTurnText).toContain(t('games.skip'));
    act(() => tree.unmount());

    act(() => { tree = TestRenderer.create(React.createElement(HuntGame, { ...props, game: { ...props.game, turn_user: 'sam' } })); });
    const partnerTurnText = tree.root.findAllByType(Text).map((node) => String(node.props.children)).join(' ');
    expect(partnerTurnText).toMatch(/Waiting for Sam’s photo/);
    expect(partnerTurnText).not.toContain(t('games.takePhoto'));
    expect(partnerTurnText).not.toContain(t('games.pickPhoto'));
    expect(partnerTurnText).not.toContain(t('games.skip'));
    act(() => tree.unmount());
  });

  it('uses the profile display name for your story initials', () => {
    let renderer: ReactTestRenderer | undefined;
    act(() => {
      renderer = create(createElement(StoryBook, {
        lines: [
          { user_id: 'me', text: 'My line', created_at: '2026-12-01T00:00:00Z' },
          { user_id: 'partner', text: 'Their line', created_at: '2026-12-02T00:00:00Z' },
        ],
        myId: 'me',
        myName: 'Mika',
        partnerName: 'Sam',
        wide: false,
      }));
    });
    if (!renderer) throw new Error('StoryBook did not render');
    const rowTexts = (line: string) => {
      const lineNode = renderer!.root.findAllByType(Text).find((node) => node.props.children === line);
      if (!lineNode?.parent?.parent) throw new Error(`row for ${line} not found`);
      return lineNode.parent.parent.findAllByType(Text).map((node) => node.props.children);
    };
    expect(rowTexts('My line')).toContain('M');
    expect(rowTexts('My line')).not.toContain('S');
    expect(rowTexts('Their line')).toContain('S');
    expect(rowTexts('Their line')).not.toContain('M');
    act(() => renderer?.unmount());
  });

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
    expect(finishedGameRowText({ ...base, status: 'done', result: { word: 'cloud', guesses: 1 } })).toEqual({ key: 'games.finishedGuess', params: { word: 'cloud', count: 1 } });
    expect(finishedGameRowText({ ...base, status: 'done', result: { word: 'cloud', guesses: 3 } })).toEqual({ key: 'games.finishedGuess', params: { word: 'cloud', count: 3 } });
    const firstGuess = finishedGameRowText({ ...base, status: 'done', result: { word: 'cloud', guesses: 1 } });
    const severalGuesses = finishedGameRowText({ ...base, status: 'done', result: { word: 'cloud', guesses: 3 } });
    expect(t(firstGuess.key, firstGuess.params)).toBe('cloud · first guess');
    expect(t(severalGuesses.key, severalGuesses.params)).toBe('cloud · 3 guesses');
    expect(finishedGameRowText({ ...base, status: 'done', result: { word: 'cloud', guesses: null, gave_up: true } })).toEqual({ key: 'games.finishedGaveUp', params: { word: 'cloud' } });
    expect(finishedGameRowText({ ...base, status: 'done', result: {} })).toEqual({ key: 'games.finishedGeneric' });
    expect(finishedGameRowText({ ...base, kind: 'remember', status: 'done', result: { both_right: 4 } })).toEqual({ key: 'games.finishedRemember', params: { count: 4 } });
    expect(finishedGameRowText({ ...base, kind: 'remember', status: 'done', result: { both_right: 0 } })).toEqual({ key: 'games.rememberedNone', suffix: { key: 'games.scoreOfFive', params: { count: 0 } } });
    expect(finishedGameRowText({ ...base, kind: 'ladder', status: 'done', result: { num: 12 } })).toEqual({ key: 'games.finishedLadder', params: { num: 12 } });
    expect(finishedGameRowText({ ...base, kind: 'twenty', status: 'done', result: { secret: 'moon', won: true, asked: 4 } })).toEqual({ key: 'games.finishedTwentyWon', params: { secret: 'moon', count: 4 } });
    expect(finishedGameRowText({ ...base, kind: 'twenty', status: 'done', result: { won: false } })).toEqual({ key: 'games.finishedTwentyLost' });
    expect(finishedGameRowText({ ...base, kind: 'hunt', status: 'done', result: { expired: true } })).toEqual({ key: 'games.finishedHuntClosed' });
    expect(finishedGameRowText({ ...base, kind: 'story', status: 'done', result: { lines: 8 } })).toEqual({ key: 'games.finishedStory', params: { count: 8 } });
  });

  it('labels recent finished games by local calendar day', () => {
    const now = new Date(2026, 11, 12, 12).getTime();
    expect(finishedGameTimeText(new Date(2026, 11, 12, 9).toISOString(), now)).toEqual({ key: 'games.finishedToday' });
    expect(finishedGameTimeText(new Date(2026, 11, 11, 12).toISOString(), now)).toEqual({ key: 'games.finishedYesterday' });
    expect(finishedGameTimeText(new Date(2026, 11, 9, 12).toISOString(), now)).toEqual({ key: 'games.finishedDaysAgo', params: { count: 3 } });
    expect(finishedGameTimeText('not-a-date', now)).toBeNull();
  });

  it('selects three forfeit cards deterministically from the game id', () => {
    const cards = ['one', 'two', 'three', 'four'];
    const selected = forfeitCardsForGame(cards, 'game-a');
    expect(selected).toHaveLength(3);
    expect(selected).toEqual(forfeitCardsForGame(cards, 'game-a'));
    expect(selected).not.toEqual(forfeitCardsForGame(cards, 'game-b'));
    expect(cards).toEqual(['one', 'two', 'three', 'four']);
    expect(forfeitCardsForGame(cards.slice(0, 2), 'game-a')).toEqual(cards.slice(0, 2));
  });

  it('uses localized rows and names for new game kinds', () => {
    expect(translatedGameNameKey('twenty')).toBe('twenty');
    expect(translatedGameNameKey('hunt')).toBe('hunt');
    expect(translatedGameNameKey('story')).toBe('story');
    expect(gameRowText({ ...base, kind: 'twenty', turn_user: 'b', state: { holder: 'a' } }, 'b', { subject: 'Mika', object: 'Mika' })).toEqual({ key: 'games.rowTwentyQuestion' });
    expect(gameRowText({ ...base, kind: 'twenty', state: { holder: 'a' } }, 'a', { subject: 'Mika', object: 'Mika' })).toEqual({ key: 'games.rowTwentyAnswer' });
    expect(gameRowText({ ...base, kind: 'hunt', state: { setter: 'a', prompt: 'Find a cloud' } }, 'b', { subject: 'Mika', object: 'Mika' })).toEqual({ key: 'games.rowHunt', params: { prompt: 'Find a cloud' } });
    expect(gameRowText({ ...base, kind: 'story', state: { lines: 6 } }, 'b', { subject: 'Mika', object: 'Mika' })).toEqual({ key: 'games.rowStoryWaiting', params: { count: 6 } });
  });

  it('builds Remember us? pick chips from completed picks only', () => {
    const result = { correct: [1, 2], picks: { a: [1, 0], b: [0, 2] } };
    expect(rememberPickChips(result, 'a', 'Mika', 0)).toEqual([
      expect.objectContaining({ who: 'you', correct: true, label: { key: 'games.pickYouRight' }, accessibilityLabel: { key: 'games.youRemembered' } }),
      expect.objectContaining({ who: 'partner', correct: false, label: { key: 'games.pickPartnerWrong', params: { name: 'Mika' } }, accessibilityLabel: { key: 'games.partnerMissed', params: { name: 'Mika' } } }),
    ]);
    expect(rememberPickChips({ correct: [1] }, 'a', 'Mika', 0)).toEqual([]);
    expect(rememberPickChips(result, 'a', 'Mika', 1)).toEqual([
      expect.objectContaining({ who: 'you', correct: false, label: { key: 'games.pickYouWrong' } }),
      expect.objectContaining({ who: 'partner', correct: true, label: { key: 'games.pickPartnerRight', params: { name: 'Mika' } } }),
    ]);
  });

  it('maps Remember us? item categories to localized prompt keys', () => {
    expect(rememberPromptKey('song')).toBe('games.promptSong');
    expect(rememberPromptKey('memory')).toBe('games.promptMemory');
    expect(rememberPromptKey('letter')).toBe('games.promptLetter');
    expect(rememberPromptKey('doodle')).toBe('games.promptDoodle');
    expect(rememberPromptKey('unknown')).toBeNull();
  });

  it('formats the monthly tally, hides it, and uses they when unnamed', () => {
    const t = { month: '2026-12', team_draws: 3, ladder_wins: { a: 2, b: 1 }, ladder_ties: 0 };
    expect(tallyLine(t, 'a', 'b', 'they', false)).toEqual({ key: 'games.tally', params: { score: 3, mine: 2, partner: 'they', theirs: 1 } });
    expect(tallyLine(t, 'a', 'b', 'they', true)).toBeNull();
  });

  it('routes game notifications to their game', () => {
    expect(decideTapTarget({ kind: 'game', game_id: 'abc' }, { now: 0, myId: 'a', proposals: null, letters: null })).toEqual({ pathname: '/games/abc' });
    // QA-P2-113: real game pushes carry the game or move kind, not 'game'.
    expect(decideTapTarget({ kind: 'twenty', game_id: 'g1' }, { now: 0, myId: 'a', proposals: null, letters: null })).toEqual({ pathname: '/games/g1' });
    expect(decideTapTarget({ kind: 'hunt', game_id: 'g1' }, { now: 0, myId: 'a', proposals: null, letters: null })).toEqual({ pathname: '/games/g1' });
    expect(decideTapTarget({ kind: 'story', game_id: 'g1' }, { now: 0, myId: 'a', proposals: null, letters: null })).toEqual({ pathname: '/games/g1' });
    expect(decideTapTarget({ kind: 'draw', game_id: 'g1' }, { now: 0, myId: 'a', proposals: null, letters: null })).toEqual({ pathname: '/games/g1' });
    expect(decideTapTarget({ kind: 'guess', game_id: 'g1' }, { now: 0, myId: 'a', proposals: null, letters: null })).toEqual({ pathname: '/games/g1' });
    expect(decideTapTarget({ kind: 'draw' }, { now: 0, myId: 'a', proposals: null, letters: null })).toEqual({ pathname: '/draw-together' });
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

describe('oneLine', () => {
  it('turns line breaks into a single space', () => {
    expect(oneLine('red\nkite')).toBe('red kite');
    expect(oneLine('red\r\nkite')).toBe('red kite');
    expect(oneLine('red\n\n\r\nkite\n')).toBe('red kite ');
    expect(oneLine('red kite')).toBe('red kite');
  });
});

describe('isHuntPromptTooShort', () => {
  it('needs 3 characters after trimming', () => {
    expect(isHuntPromptTooShort('')).toBe(true);
    expect(isHuntPromptTooShort('ab')).toBe(true);
    expect(isHuntPromptTooShort('abc')).toBe(false);
    expect(isHuntPromptTooShort('   ')).toBe(true);
    expect(isHuntPromptTooShort('  ab  ')).toBe(true);
    expect(isHuntPromptTooShort('  abc  ')).toBe(false);
  });
});

describe('isCheckingMoves', () => {
  const first = { firstRefetch: true, status: 'open' as const, fetchStatuses: ['fetching', 'idle'] as const };
  it('shows during the first refetch of a cached open game, for either query', () => {
    expect(isCheckingMoves(first)).toBe(true);
    expect(isCheckingMoves({ ...first, fetchStatuses: ['idle', 'fetching'] })).toBe(true);
  });
  it('stays hidden on a later refetch', () => {
    expect(isCheckingMoves({ ...first, firstRefetch: false })).toBe(false);
  });
  it('clears when the fetch ends, fails or is paused offline', () => {
    expect(isCheckingMoves({ ...first, fetchStatuses: ['idle', 'idle'] })).toBe(false);
    expect(isCheckingMoves({ ...first, fetchStatuses: ['paused', 'paused'] })).toBe(false);
  });
  it('stays hidden for a finished game or with nothing cached', () => {
    expect(isCheckingMoves({ ...first, status: 'done' })).toBe(false);
    expect(isCheckingMoves({ ...first, status: 'cancelled' })).toBe(false);
    expect(isCheckingMoves({ ...first, status: undefined })).toBe(false);
  });
});

it('treats a hunt past its deadline as closed, and says the day of one that is not today', () => {
  const now = new Date(2026, 11, 27, 12).getTime();
  const hunt: GameRow = { ...base, kind: 'hunt', turn_user: 'a', state: { setter: 'b', prompt: 'Cloud', deadline: new Date(now - 1000).toISOString() } };
  const closed = closeExpiredHunt(hunt, now);
  expect(closed).toMatchObject({ status: 'done', finished_at: hunt.state.deadline, result: { expired: true } });
  expect(buildGameSections([closed], 'a', new Set(), null)).toEqual({ yourTurn: [], waiting: [] });
  expect(finishedGameRowText(closed)).toEqual({ key: 'games.finishedHuntClosed' });
  const running = { ...hunt, state: { ...hunt.state, deadline: new Date(now + 1000).toISOString() } };
  expect(closeExpiredHunt(running, now)).toBe(running);
  jest.useFakeTimers({ now });
  const shown = (deadline: Date) => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(React.createElement(HuntGame, { game: { id: 'h', status: 'open', turn_user: 'sam', state: { prompt: 'x', deadline: deadline.toISOString() }, result: null }, myId: 'me', partnerName: 'Sam', wide: false, onBack: jest.fn() })); });
    const text = tree.root.findAllByType(Text).map((node) => String(node.props.children)).join(' ');
    act(() => tree.unmount());
    return text;
  };
  const weekday = (d: Date) => new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(d);
  const later = new Date(2026, 11, 27, 19, 5); const tomorrow = new Date(2026, 11, 28, 9);
  expect(shown(later)).not.toContain(weekday(later));
  expect(shown(tomorrow)).toContain(weekday(tomorrow));
  jest.useRealTimers();
});
