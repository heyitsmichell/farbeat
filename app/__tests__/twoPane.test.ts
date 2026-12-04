import { chunk, leftPaneWidth } from '../src/lib/twoPane';

describe('leftPaneWidth', () => {
  it('centres the gutter on splitX', () => {
    expect(leftPaneWidth(420, 24, 80)).toBe(328); // 420 - 12 - 80
  });
  it('is null until measured', () => expect(leftPaneWidth(420, 24, null)).toBeNull());
  it('falls back below 280', () => expect(leftPaneWidth(300, 24, 80)).toBeNull());
});

describe('chunk', () => {
  it('groups into rows', () => expect(chunk([1, 2, 3, 4, 5], 3)).toEqual([[1, 2, 3], [4, 5]]));
  it('handles empty', () => expect(chunk([], 3)).toEqual([]));
});
