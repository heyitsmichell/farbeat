import { initialOf, storyPages, twentyLog, type StoryLine, type TwentyMove } from '../src/lib/twentyStory';

const move = (
  kind: TwentyMove['kind'],
  payload: TwentyMove['payload'],
  created_at = '2026-12-11T00:00:00Z',
): TwentyMove => ({ user_id: 'a', kind, payload, created_at });

const line = (n: number): StoryLine => ({
  user_id: n % 2 ? 'a' : 'b',
  text: `Line ${n}`,
  created_at: `2026-12-11T00:00:${String(n).padStart(2, '0')}Z`,
});

describe('20 questions and story helpers', () => {
  it('pairs asks and guesses with their matching answers in move order', () => {
    expect(twentyLog([
      move('ask', { text: 'Does it fit?' }),
      move('answer', { answer: 'yes', to: 'Does it fit?', guess: false }),
      move('guess', { text: 'The moon' }),
      move('answer', { answer: 'no', to: 'The moon', guess: true }),
      move('ask', { text: 'Is it bright?' }),
      move('answer', { answer: 'sort_of', to: 'Is it bright?', guess: false }),
    ])).toEqual([
      { text: 'Does it fit?', guess: false, answer: 'yes' },
      { text: 'The moon', guess: true, answer: 'no' },
      { text: 'Is it bright?', guess: false, answer: 'sort_of' },
    ]);
  });

  it('pairs repeated text with the newest unanswered entry and ignores orphan answers', () => {
    expect(twentyLog([
      move('answer', { answer: 'yes', to: 'Again?', guess: false }),
      move('ask', { text: 'Again?' }),
      move('ask', { text: 'Again?' }),
      move('answer', { answer: 'no', to: 'Again?', guess: false }),
    ])).toEqual([
      { text: 'Again?', guess: false, answer: null },
      { text: 'Again?', guess: false, answer: 'no' },
    ]);
  });

  it('splits story lines into pages without empty trailing pages', () => {
    const lines = Array.from({ length: 9 }, (_, i) => line(i + 1));
    const pages = storyPages(lines, 4);
    expect(pages.map((page) => page.length)).toEqual([4, 4, 1]);
    expect(pages.flat()).toEqual(lines);
    expect(storyPages(lines.slice(0, 8), 8)).toEqual([lines.slice(0, 8)]);
    expect(storyPages([], 4)).toEqual([]);
    expect(storyPages([line(1), line(2)], 0)).toEqual([[line(1), line(2)]]);
  });

  it('returns an uppercase initial or a question mark for unnamed writers', () => {
    expect(initialOf('  mika')).toBe('M');
    expect(initialOf(' élan')).toBe('É');
    expect(initialOf('  ')).toBe('?');
    expect(initialOf(null)).toBe('?');
  });
});
