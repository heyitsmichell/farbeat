import type { TKey, TParams } from '../i18n/types';

export type GameKind = 'draw_guess' | 'ladder' | 'remember';
export type GameStatus = 'open' | 'done' | 'cancelled';
export type DrawPhase = 'pick' | 'draw' | 'guess';
export type GameState = { phase?: DrawPhase; drawer?: string; misses?: number; hint?: string; length?: number; questions?: RememberQuestion[]; answered?: string[] };
export type GameResult = Record<string, unknown> | null;
export type GameRow = { id: string; couple_id: string; kind: GameKind; status: GameStatus; turn_user: string | null; state: GameState; result: GameResult; created_by: string; ladder_day: string | null; created_at: string; finished_at: string | null };
export type GameMove = { id: string; game_id: string; user_id: string; kind: string; payload: Record<string, unknown>; created_at: string };
export type RememberQuestion = { i: number; prompt: string; item: { category: 'song' | 'memory' | 'letter' | 'doodle'; label: string }; options: string[] };
export type GameTally = { month: string; team_draws: number; ladder_wins: Record<string, number>; ladder_ties: number };
export type LadderToday = { day: string; num: number; start_word: string; end_word: string; min_steps: number; mine: { steps: number } | null; partner_done: boolean; result: GameResult };

export type HubSections = { yourTurn: GameRow[]; waiting: GameRow[] };
export function buildGameSections(games: GameRow[], myId: string, answeredRemember: ReadonlySet<string>, ladder: LadderToday | null): HubSections {
  const yourTurn = games.filter((g) => g.status === 'open' && (g.turn_user === myId || (g.kind === 'remember' && !answeredRemember.has(g.id))));
  const waiting = games.filter((g) => g.status === 'open' && (g.turn_user != null && g.turn_user !== myId || (g.kind === 'remember' && answeredRemember.has(g.id))));
  if (ladder && !ladder.result) {
    if (!ladder.mine) yourTurn.push({ id: `ladder:${ladder.day}`, couple_id: '', kind: 'ladder', status: 'open', turn_user: myId, state: {}, result: null, created_by: '', ladder_day: ladder.day, created_at: ladder.day, finished_at: null });
    else if (!ladder.partner_done) waiting.push({ id: `ladder:${ladder.day}`, couple_id: '', kind: 'ladder', status: 'open', turn_user: null, state: {}, result: null, created_by: '', ladder_day: ladder.day, created_at: ladder.day, finished_at: null });
  }
  return { yourTurn, waiting };
}

export type GameCopyKey = Extract<TKey, `games.${string}`>;
export type GameCopy = { key: GameCopyKey; params?: TParams; suffix?: { key: GameCopyKey; params?: TParams } };
export type GamePartnerNames = { subject: string; object: string };
export function gameRowText(g: GameRow, myId: string, names: GamePartnerNames, ladderSteps?: number | null): GameCopy {
  if (g.kind === 'ladder') {
    if (g.turn_user === myId) return { key: 'games.rowLadder' };
    if (g.id.startsWith('ladder:') && ladderSteps != null) return { key: 'games.waitingLadder', params: { count: ladderSteps, name: names.subject } };
    return { key: 'games.rowLadderWaiting', params: { name: names.subject } };
  }
  if (g.kind === 'remember') return g.state.answered?.includes(myId) ? { key: 'games.waiting', params: { name: names.object } } : { key: 'games.rowRemember' };
  if (g.state.phase === 'pick' && g.state.drawer === myId) return { key: 'games.rowPick' };
  if (g.state.phase === 'draw' && g.state.drawer === myId) return { key: 'games.rowDraw' };
  if (g.state.phase === 'guess' && g.state.drawer !== myId) return { key: 'games.rowGuess', params: { name: names.subject } };
  return g.turn_user === myId ? { key: 'games.rowYourTurn' } : { key: 'games.waiting', params: { name: names.object } };
}

export function finishedGameRowText(g: GameRow): GameCopy {
  const result = g.result ?? {};
  if (g.kind === 'draw_guess') {
    const word = typeof result.word === 'string' ? result.word : null;
    if (!word) return { key: 'games.finishedGeneric' };
    if (result.gave_up === true) return { key: 'games.finishedGaveUp', params: { word } };
    if (typeof result.guesses === 'number' && Number.isFinite(result.guesses)) return { key: 'games.finishedGuess', params: { word, count: result.guesses } };
    return { key: 'games.finishedGeneric' };
  }
  if (g.kind === 'remember') {
    if (typeof result.both_right !== 'number' || !Number.isFinite(result.both_right)) return { key: 'games.finishedGeneric' };
    if (result.both_right === 0) return { key: 'games.rememberedNone', suffix: { key: 'games.scoreOfFive', params: { count: 0 } } };
    return { key: 'games.finishedRemember', params: { count: result.both_right } };
  }
  return typeof result.num === 'number' && Number.isFinite(result.num)
    ? { key: 'games.finishedLadder', params: { num: result.num } }
    : { key: 'games.finishedGeneric' };
}

export type RememberPickChip = { who: 'you' | 'partner'; correct: boolean; label: GameCopy; accessibilityLabel: GameCopy };
export function rememberPickChips(
  result: { correct?: number[]; picks?: Record<string, number[]> } | null,
  myId: string,
  partnerName: string,
  questionIndex: number,
): RememberPickChip[] {
  if (!result?.picks || !Array.isArray(result.correct)) return [];
  const correctIndex = result.correct[questionIndex];
  if (typeof correctIndex !== 'number') return [];
  const otherId = Object.keys(result.picks).find((id) => id !== myId);
  const entries: { who: 'you' | 'partner'; values: number[] | undefined }[] = [
    { who: 'you', values: result.picks[myId] },
    { who: 'partner', values: otherId ? result.picks[otherId] : undefined },
  ];
  const chips: RememberPickChip[] = [];
  for (const { who, values } of entries) {
    const pick = values?.[questionIndex];
    if (typeof pick !== 'number') continue;
    const isCorrect = pick === correctIndex;
    const params = who === 'partner' ? { name: partnerName } : undefined;
    const labelKey: GameCopyKey = who === 'you' ? (isCorrect ? 'games.pickYouRight' : 'games.pickYouWrong') : (isCorrect ? 'games.pickPartnerRight' : 'games.pickPartnerWrong');
    const accessibilityKey: GameCopyKey = who === 'you' ? (isCorrect ? 'games.youRemembered' : 'games.youMissed') : (isCorrect ? 'games.partnerRemembered' : 'games.partnerMissed');
    chips.push({
      who,
      correct: isCorrect,
      label: { key: labelKey, ...(params ? { params } : {}) },
      accessibilityLabel: { key: accessibilityKey, ...(params ? { params } : {}) },
    });
  }
  return chips;
}

export function translatedGameNameKey(kind: GameKind): 'draw' | 'ladder' | 'remember' {
  return kind === 'draw_guess' ? 'draw' : kind === 'ladder' ? 'ladder' : 'remember';
}

export function checkLadderStep(previous: string, next: string): boolean {
  if (!previous || !next || previous.length !== next.length) return false;
  let changes = 0;
  for (let i = 0; i < previous.length; i++) if (previous[i] !== next[i] && ++changes > 1) return false;
  return changes === 1;
}

export function tallyLine(tally: GameTally | null | undefined, myId: string, partnerId: string | null, partnerName: string, hidden: boolean): GameCopy | null {
  if (hidden || !tally) return null;
  const me = tally.ladder_wins?.[myId] ?? 0;
  const them = partnerId ? tally.ladder_wins?.[partnerId] ?? 0 : 0;
  return { key: 'games.tally', params: { score: tally.team_draws, mine: me, partner: partnerName, theirs: them } };
}

export function notEnoughHistoryTotal(detail: unknown): number {
  try {
    const v = typeof detail === 'string' ? JSON.parse(detail) : detail;
    if (!v || typeof v !== 'object') return 0;
    return ['songs', 'memories', 'letters', 'doodles'].reduce((n, k) => n + (Number.isFinite(Number((v as Record<string, unknown>)[k])) ? Number((v as Record<string, unknown>)[k]) : 0), 0);
  } catch { return 0; }
}

