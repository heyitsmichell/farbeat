export type TwentyAnswer = 'yes' | 'no' | 'sort_of';

export type TwentyMove = {
  user_id: string;
  kind: 'ask' | 'guess' | 'answer' | 'give_up';
  payload: { text?: string; answer?: TwentyAnswer; to?: string; guess?: boolean };
  created_at: string;
};

export type TwentyLogEntry = {
  text: string;
  guess: boolean;
  answer: TwentyAnswer | null;
};

export type StoryLine = { user_id: string; text: string; created_at: string };

export function twentyLog(moves: readonly TwentyMove[]): TwentyLogEntry[] {
  const entries: TwentyLogEntry[] = [];

  for (const move of moves) {
    if (move.kind === 'ask' || move.kind === 'guess') {
      if (typeof move.payload.text === 'string') {
        entries.push({ text: move.payload.text, guess: move.kind === 'guess', answer: null });
      }
      continue;
    }

    if (move.kind !== 'answer' || !move.payload.to || !move.payload.answer) continue;
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const entry = entries[i];
      if (!entry) continue;
      if (
        entry.answer === null
        && entry.text === move.payload.to
        && entry.guess === (move.payload.guess === true)
      ) {
        entry.answer = move.payload.answer;
        break;
      }
    }
  }

  return entries;
}

export function storyPages(lines: readonly StoryLine[], perPage: number): StoryLine[][] {
  if (lines.length === 0) return [];
  if (!Number.isFinite(perPage) || perPage < 1) return [lines.slice()];
  const pageSize = Math.floor(perPage);
  const pages: StoryLine[][] = [];
  for (let start = 0; start < lines.length; start += pageSize) {
    pages.push(lines.slice(start, start + pageSize));
  }
  return pages;
}

export function initialOf(name: string | null | undefined): string {
  return Array.from(name?.trim() ?? '')[0]?.toLocaleUpperCase() ?? '?';
}
