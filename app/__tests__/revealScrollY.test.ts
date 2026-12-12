import { revealScrollY } from '../src/components/KeyboardAvoid';

describe('revealScrollY', () => {
  it('scrolls so the button bottom sits at the visible bottom when the field still fits', () => {
    expect(revealScrollY({ fieldTop: 400, actionBottom: 560, visibleHeight: 300 })).toBe(272);
  });
  it('never pushes the field off the top when both cannot fit', () => {
    expect(revealScrollY({ fieldTop: 100, actionBottom: 700, visibleHeight: 200 })).toBe(88);
  });
  it('never goes negative', () => {
    expect(revealScrollY({ fieldTop: 5, actionBottom: 100, visibleHeight: 400 })).toBe(0);
  });
});
